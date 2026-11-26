import { useState, useEffect, useCallback } from "react";
import {
  MessageCircle,
  Check,
  CheckCircle2,
  X,
  RotateCcw,
  Clock,
  AlertCircle,
  User,
  ShieldAlert,
} from "lucide-react";
import { api } from "../api";
import { Card } from "../components/Card";
import type { DoctorReviewItem } from "../types";

export type ReviewTab = "PENDING" | "APPROVED" | "REJECTED" | "FOLLOWED_UP" | "LEGACY";

export function getFriendlyReason(reasonCode: string): string {
  const map: Record<string, string> = {
    SAFETY_RISK: "Safety Guidance",
    CKD_LIMIT_EXCEEDED: "CKD Nutrient Limit",
    EATING_DISORDER: "Eating Disorder Guidance",
    OUT_OF_SCOPE: "Out of Scope Guidance",
    HIGH_POTASSIUM: "High Potassium Alert",
    HIGH_SODIUM: "High Sodium Alert",
    HIGH_PHOSPHORUS: "High Phosphorus Alert",
    HYPOGLYCEMIA_RISK: "Hypoglycemia Alert",
    DIALYSIS_RESTRICTION: "Dialysis Guidance",
    PREGNANCY_WARNING: "Pregnancy Guidance",
    UNVERIFIED_FOOD: "Unverified Nutrient Content",
    CLINICAL_REVIEW_REQUIRED: "Clinical Review Required",
  };
  if (map[reasonCode]) return map[reasonCode];
  if (!reasonCode) return "Clinical Flag";
  return reasonCode
    .replace(/_/g, " ")
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function translateError(err: any): string {
  const status = err?.status;
  if (status === 403) {
    return "You do not have permission to review this patient (not assigned).";
  }
  if (status === 409) {
    return "This review item has already been modified or conflicts with the requested action. The list has been refreshed.";
  }
  if (status === 400) {
    return err?.message || "Please provide a valid clinical note (up to 1000 characters).";
  }
  return "Unable to complete this review action right now. Please try again.";
}

export function DoctorQueue({
  data,
  refresh,
  notify,
}: {
  data: any;
  refresh: () => void;
  notify: (s: string) => void;
}) {
  const [activeTab, setActiveTab] = useState<ReviewTab>("PENDING");
  const [reviews, setReviews] = useState<DoctorReviewItem[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [submittingId, setSubmittingId] = useState<number | null>(null);
  const [feedback, setFeedback] = useState<{
    text: string;
    type: "success" | "error" | "info";
  } | null>(null);

  // Confirmation / input states for actions
  const [confirmApproveId, setConfirmApproveId] = useState<number | null>(null);
  const [confirmRevokeId, setConfirmRevokeId] = useState<number | null>(null);
  const [rejectState, setRejectState] = useState<{
    id: number;
    note: string;
    error: string | null;
  } | null>(null);
  const [followUpState, setFollowUpState] = useState<{
    id: number;
    note: string;
    error: string | null;
  } | null>(null);

  const loadReviews = useCallback(async (tab: ReviewTab) => {
    if (tab === "LEGACY") return;
    setLoading(true);
    try {
      const res = await api<{ items: DoctorReviewItem[] }>(
        `/doctor/reviews?status=${tab}`
      );
      setReviews(res?.items || []);
    } catch (err: any) {
      setFeedback({ text: translateError(err), type: "error" });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // Reset transient action panels on tab change
    setConfirmApproveId(null);
    setConfirmRevokeId(null);
    setRejectState(null);
    setFollowUpState(null);
    setFeedback(null);

    if (activeTab !== "LEGACY") {
      loadReviews(activeTab);
    }
  }, [activeTab, loadReviews]);

  // Modern Approve Action
  const handleApprove = async (id: number) => {
    if (submittingId !== null) return; // double-click prevention
    setSubmittingId(id);
    try {
      await api(`/doctor/reviews/${id}/approve`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      setConfirmApproveId(null);
      setFeedback({ text: "Answer approved successfully.", type: "success" });
      await loadReviews(activeTab);
      refresh();
    } catch (err: any) {
      setFeedback({ text: translateError(err), type: "error" });
      if (err?.status === 409) {
        await loadReviews(activeTab);
      }
    } finally {
      setSubmittingId(null);
    }
  };

  // Modern Reject Action
  const handleReject = async (id: number) => {
    if (submittingId !== null) return; // double-click prevention
    if (!rejectState || rejectState.id !== id) return;

    const trimmedNote = rejectState.note.trim();
    if (!trimmedNote) {
      setRejectState({
        ...rejectState,
        error: "A clinical note is required to reject an answer.",
      });
      return;
    }

    setSubmittingId(id);
    try {
      await api(`/doctor/reviews/${id}/reject`, {
        method: "POST",
        body: JSON.stringify({ note: trimmedNote }),
      });
      setRejectState(null);
      setFeedback({
        text: "Answer rejected and returned to needs review.",
        type: "success",
      });
      await loadReviews(activeTab);
      refresh();
    } catch (err: any) {
      setFeedback({ text: translateError(err), type: "error" });
      if (err?.status === 409) {
        await loadReviews(activeTab);
      }
    } finally {
      setSubmittingId(null);
    }
  };

  // Modern Revoke Action
  const handleRevoke = async (id: number) => {
    if (submittingId !== null) return; // double-click prevention
    setSubmittingId(id);
    try {
      await api(`/doctor/reviews/${id}/revoke`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      setConfirmRevokeId(null);
      setFeedback({
        text: "Approval revoked; item returned to pending review.",
        type: "success",
      });
      await loadReviews(activeTab);
      refresh();
    } catch (err: any) {
      setFeedback({ text: translateError(err), type: "error" });
      if (err?.status === 409) {
        await loadReviews(activeTab);
      }
    } finally {
      setSubmittingId(null);
    }
  };

  // Modern Follow-up Action
  const handleFollowUp = async (id: number) => {
    if (submittingId !== null) return; // double-click prevention
    setSubmittingId(id);
    try {
      const note = followUpState?.id === id ? followUpState.note.trim() : undefined;
      await api(`/doctor/reviews/${id}/follow-up`, {
        method: "POST",
        body: JSON.stringify({ note: note || undefined }),
      });
      setFollowUpState(null);
      setFeedback({
        text: "Marked as followed up successfully.",
        type: "success",
      });
      await loadReviews(activeTab);
      refresh();
    } catch (err: any) {
      setFeedback({ text: translateError(err), type: "error" });
      if (err?.status === 409) {
        await loadReviews(activeTab);
      }
    } finally {
      setSubmittingId(null);
    }
  };

  // Legacy Queue Submit
  const handleLegacySubmit = async (
    itemId: string | number,
    status: "VERIFIED" | "REJECTED"
  ) => {
    if (submittingId !== null) return;
    setSubmittingId(Number(itemId));
    try {
      await api(`/doctor/verification-queue/${itemId}`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      });
      notify("Saved successfully");
      refresh();
    } catch (e: any) {
      notify((e as Error).message);
    } finally {
      setSubmittingId(null);
    }
  };

  const legacyItems = data?.items || [];

  return (
    <div className="queue-list" style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
      {/* Accessible Status Tabs */}
      <div
        className="tabs"
        role="tablist"
        aria-label="Doctor review queue status filters"
        style={{ width: "100%", maxWidth: "600px", display: "flex", flexWrap: "wrap", gap: "6px" }}
      >
        <button
          role="tab"
          id="tab-pending"
          aria-selected={activeTab === "PENDING"}
          aria-controls="review-panel"
          className={activeTab === "PENDING" ? "selected" : ""}
          onClick={() => setActiveTab("PENDING")}
        >
          Pending
        </button>
        <button
          role="tab"
          id="tab-approved"
          aria-selected={activeTab === "APPROVED"}
          aria-controls="review-panel"
          className={activeTab === "APPROVED" ? "selected" : ""}
          onClick={() => setActiveTab("APPROVED")}
        >
          Approved
        </button>
        <button
          role="tab"
          id="tab-rejected"
          aria-selected={activeTab === "REJECTED"}
          aria-controls="review-panel"
          className={activeTab === "REJECTED" ? "selected" : ""}
          onClick={() => setActiveTab("REJECTED")}
        >
          Rejected
        </button>
        <button
          role="tab"
          id="tab-followed_up"
          aria-selected={activeTab === "FOLLOWED_UP"}
          aria-controls="review-panel"
          className={activeTab === "FOLLOWED_UP" ? "selected" : ""}
          onClick={() => setActiveTab("FOLLOWED_UP")}
        >
          Followed up
        </button>
        <button
          role="tab"
          id="tab-legacy"
          aria-selected={activeTab === "LEGACY"}
          aria-controls="review-panel"
          className={activeTab === "LEGACY" ? "selected" : ""}
          onClick={() => setActiveTab("LEGACY")}
        >
          Older items
        </button>
      </div>

      {/* Screen-reader and visible feedback banner */}
      <div
        role="status"
        aria-live="polite"
        style={{
          minHeight: feedback ? "auto" : "0",
          margin: feedback ? "4px 0" : "0",
        }}
      >
        {feedback && (
          <div
            style={{
              padding: "10px 14px",
              borderRadius: "8px",
              fontSize: "13px",
              display: "flex",
              alignItems: "center",
              gap: "8px",
              backgroundColor:
                feedback.type === "error"
                  ? "#fef2f2"
                  : feedback.type === "success"
                  ? "#ecfdf5"
                  : "#f0f9ff",
              color:
                feedback.type === "error"
                  ? "#991b1b"
                  : feedback.type === "success"
                  ? "#065f46"
                  : "#0369a1",
              border: `1px solid ${
                feedback.type === "error"
                  ? "#fecaca"
                  : feedback.type === "success"
                  ? "#a7f3d0"
                  : "#bae6fd"
              }`,
            }}
          >
            {feedback.type === "error" ? (
              <AlertCircle size={16} aria-hidden="true" />
            ) : feedback.type === "success" ? (
              <CheckCircle2 size={16} aria-hidden="true" />
            ) : (
              <Clock size={16} aria-hidden="true" />
            )}
            <span>{feedback.text}</span>
          </div>
        )}
      </div>

      {/* Main Review List Panel */}
      <div id="review-panel" role="tabpanel" aria-labelledby={`tab-${activeTab.toLowerCase()}`}>
        {activeTab === "LEGACY" ? (
          /* Older Items (Legacy verification queue) */
          legacyItems.length > 0 ? (
            legacyItems.map((x: any) => (
              <Card
                key={x.id}
                title={x.question || "Patient inquiry"}
                subtitle={`${x.patient_name || "Patient"} · ${x.created_at?.slice(0, 10) || ""}`}
                icon={MessageCircle}
              >
                <div
                  className="review-answer"
                  style={{
                    whiteSpace: "pre-wrap",
                    color: "var(--ink)",
                    margin: "10px 0 16px",
                    lineHeight: "1.5",
                  }}
                >
                  {x.answer}
                </div>
                <div className="toolbar" style={{ display: "flex", gap: "10px", alignItems: "center" }}>
                  <button
                    className="button primary sm"
                    disabled={submittingId !== null}
                    onClick={() => handleLegacySubmit(x.id, "VERIFIED")}
                  >
                    <Check size={16} aria-hidden="true" /> Approve
                  </button>
                  <button
                    className="button subtle sm"
                    disabled={submittingId !== null}
                    onClick={() => handleLegacySubmit(x.id, "REJECTED")}
                  >
                    <X size={16} aria-hidden="true" /> Reject
                  </button>
                </div>
              </Card>
            ))
          ) : (
            <div
              className="empty-state-card"
              style={{
                background: "#fff",
                borderRadius: 14,
                border: "1px solid var(--line)",
                padding: "48px 20px",
                textAlign: "center",
              }}
            >
              <CheckCircle2 size={40} style={{ color: "var(--teal)", margin: "0 auto 12px" }} />
              <b style={{ fontSize: 16, display: "block" }}>No older items</b>
              <p style={{ color: "var(--muted)", margin: "4px 0 0" }}>
                There are no legacy queue items awaiting review.
              </p>
            </div>
          )
        ) : loading ? (
          <div
            style={{
              padding: "48px 20px",
              textAlign: "center",
              background: "#fff",
              borderRadius: 14,
              border: "1px solid var(--line)",
            }}
          >
            <Clock size={32} style={{ color: "var(--teal)", margin: "0 auto 8px" }} />
            <p style={{ color: "var(--muted)" }}>Loading reviews...</p>
          </div>
        ) : reviews.length > 0 ? (
          reviews.map((item) => {
            const friendlyReason = getFriendlyReason(item.primaryReason);
            const isSubmitting = submittingId === item.id;
            const isConfirmingApprove = confirmApproveId === item.id;
            const isConfirmingRevoke = confirmRevokeId === item.id;
            const isRejecting = rejectState?.id === item.id;
            const isFollowingUp = followUpState?.id === item.id;

            return (
              <Card
                key={item.id}
                title={item.question || "Patient inquiry"}
                subtitle={`${item.patientName} · ${item.createdAt?.slice(0, 16).replace("T", " ")}`}
                icon={MessageCircle}
              >
                {/* Meta details header: Patient, Status, Reason */}
                <div
                  style={{
                    display: "flex",
                    flexWrap: "wrap",
                    alignItems: "center",
                    gap: "10px",
                    margin: "8px 0 12px",
                  }}
                >
                  {/* Status Badge */}
                  <span
                    style={{
                      padding: "4px 10px",
                      borderRadius: "6px",
                      fontSize: "12px",
                      fontWeight: 700,
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "5px",
                      backgroundColor:
                        item.status === "APPROVED"
                          ? "#e9f4ee"
                          : item.status === "REJECTED"
                          ? "#fdf2f2"
                          : item.status === "FOLLOWED_UP"
                          ? "#f0f9ff"
                          : "#fff8e6",
                      color:
                        item.status === "APPROVED"
                          ? "#167d73"
                          : item.status === "REJECTED"
                          ? "#991b1b"
                          : item.status === "FOLLOWED_UP"
                          ? "#0369a1"
                          : "#8c6b12",
                      border: `1px solid ${
                        item.status === "APPROVED"
                          ? "#c9e6db"
                          : item.status === "REJECTED"
                          ? "#fecaca"
                          : item.status === "FOLLOWED_UP"
                          ? "#bae6fd"
                          : "#fae8b4"
                      }`,
                    }}
                  >
                    {item.status === "APPROVED" ? (
                      <CheckCircle2 size={13} aria-hidden="true" />
                    ) : item.status === "REJECTED" ? (
                      <X size={13} aria-hidden="true" />
                    ) : item.status === "FOLLOWED_UP" ? (
                      <Check size={13} aria-hidden="true" />
                    ) : (
                      <Clock size={13} aria-hidden="true" />
                    )}
                    {item.status === "APPROVED"
                      ? "Doctor Approved"
                      : item.status === "REJECTED"
                      ? "Rejected"
                      : item.status === "FOLLOWED_UP"
                      ? "Followed Up"
                      : "Pending Review"}
                  </span>

                  {/* Primary Reason Badge */}
                  <span
                    style={{
                      padding: "4px 10px",
                      borderRadius: "6px",
                      fontSize: "12px",
                      fontWeight: 600,
                      backgroundColor: "#f1f5f9",
                      color: "#334155",
                      border: "1px solid #cbd5e1",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "4px",
                    }}
                  >
                    <ShieldAlert size={13} aria-hidden="true" />
                    {friendlyReason}
                  </span>

                  {/* Joined reasons if different */}
                  {item.joinedReasons &&
                    item.joinedReasons !== item.primaryReason && (
                      <span
                        style={{
                          fontSize: "11px",
                          color: "var(--muted)",
                        }}
                      >
                        (All flags: {item.joinedReasons})
                      </span>
                    )}

                  {/* Patient Name */}
                  <span
                    style={{
                      marginLeft: "auto",
                      fontSize: "12px",
                      color: "var(--muted)",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "4px",
                    }}
                  >
                    <User size={13} aria-hidden="true" />
                    {item.patientName}
                  </span>
                </div>

                {/* Plain-text answer (no HTML or markdown parsing) */}
                <div
                  className="review-answer"
                  style={{
                    whiteSpace: "pre-wrap",
                    color: "var(--ink)",
                    margin: "12px 0 16px",
                    lineHeight: "1.6",
                    background: "#f8faf9",
                    padding: "12px 14px",
                    borderRadius: "8px",
                    border: "1px solid var(--line)",
                  }}
                >
                  {item.answer}
                </div>

                {/* Latest Audit Event Details */}
                {item.latestEvent && (
                  <div
                    style={{
                      background: "#f8fafc",
                      border: "1px solid #e2e8f0",
                      borderRadius: "8px",
                      padding: "10px 12px",
                      margin: "10px 0 16px",
                      fontSize: "12px",
                      color: "#475569",
                    }}
                  >
                    <div style={{ fontWeight: 600, marginBottom: item.latestEvent.note ? "4px" : "0" }}>
                      Latest action:{" "}
                      <span style={{ color: "var(--ink)" }}>
                        {item.latestEvent.action === "APPROVE"
                          ? "Approved"
                          : item.latestEvent.action === "REJECT"
                          ? "Rejected"
                          : item.latestEvent.action === "FOLLOW_UP"
                          ? "Followed Up"
                          : "Revoked"}
                      </span>
                      {" · "}
                      <span style={{ color: "var(--muted)" }}>
                        {item.latestEvent.createdAt?.slice(0, 16).replace("T", " ")}
                      </span>
                    </div>
                    {item.latestEvent.note && (
                      <div
                        style={{
                          whiteSpace: "pre-wrap",
                          marginTop: "4px",
                          paddingTop: "4px",
                          borderTop: "1px dashed #cbd5e1",
                          color: "#334155",
                        }}
                      >
                        <strong>Doctor note: </strong>
                        {item.latestEvent.note}
                      </div>
                    )}
                  </div>
                )}

                {/* Offline Guidance Notice */}
                {item.isOfflineGuidance && (
                  <div
                    data-testid="offline-guidance-notice"
                    style={{
                      background: "#f0f9ff",
                      border: "1px solid #bae6fd",
                      borderRadius: "8px",
                      padding: "10px 12px",
                      margin: "10px 0 14px",
                      fontSize: "13px",
                      color: "#0369a1",
                      display: "flex",
                      alignItems: "center",
                      gap: "8px",
                      fontWeight: 600,
                    }}
                  >
                    <AlertCircle size={16} aria-hidden="true" style={{ flexShrink: 0 }} />
                    <span>Patient asked this while the assistant was offline. Please follow up.</span>
                  </div>
                )}

                {/* Action Panels and Buttons */}
                {isConfirmingApprove ? (
                  /* Approve Confirmation Step */
                  <div
                    style={{
                      background: "#ecfdf5",
                      border: "1px solid #a7f3d0",
                      borderRadius: "8px",
                      padding: "12px 14px",
                      display: "flex",
                      flexWrap: "wrap",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: "10px",
                    }}
                  >
                    <span style={{ fontSize: "13px", color: "#065f46", fontWeight: 600 }}>
                      Are you sure you want to approve this advice for the patient?
                    </span>
                    <div style={{ display: "flex", gap: "8px" }}>
                      <button
                        className="button primary sm"
                        disabled={isSubmitting}
                        onClick={() => handleApprove(item.id)}
                      >
                        Confirm Approve
                      </button>
                      <button
                        className="button subtle sm"
                        disabled={isSubmitting}
                        onClick={() => setConfirmApproveId(null)}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : isConfirmingRevoke ? (
                  /* Revoke Confirmation Step */
                  <div
                    style={{
                      background: "#fffbeb",
                      border: "1px solid #fde68a",
                      borderRadius: "8px",
                      padding: "12px 14px",
                      display: "flex",
                      flexWrap: "wrap",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: "10px",
                    }}
                  >
                    <span style={{ fontSize: "13px", color: "#92400e", fontWeight: 600 }}>
                      Are you sure you want to revoke approval? This item will return to Pending review.
                    </span>
                    <div style={{ display: "flex", gap: "8px" }}>
                      <button
                        className="button danger sm"
                        disabled={isSubmitting}
                        onClick={() => handleRevoke(item.id)}
                      >
                        Confirm Revoke
                      </button>
                      <button
                        className="button subtle sm"
                        disabled={isSubmitting}
                        onClick={() => setConfirmRevokeId(null)}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : isRejecting ? (
                  /* Reject Form with Required Note & Character Counter */
                  <div
                    style={{
                      background: "#fdf2f2",
                      border: "1px solid #fecaca",
                      borderRadius: "8px",
                      padding: "14px",
                      display: "flex",
                      flexDirection: "column",
                      gap: "8px",
                    }}
                  >
                    <label
                      htmlFor={`reject-note-${item.id}`}
                      style={{ fontSize: "13px", fontWeight: 700, color: "#991b1b" }}
                    >
                      Clinical rejection note (required):
                    </label>
                    <textarea
                      id={`reject-note-${item.id}`}
                      rows={3}
                      maxLength={1000}
                      value={rejectState.note}
                      placeholder="Explain the clinical concern or dietary correction for this response..."
                      onChange={(e) =>
                        setRejectState({
                          ...rejectState,
                          note: e.target.value,
                          error: null,
                        })
                      }
                      style={{
                        width: "100%",
                        padding: "8px 10px",
                        borderRadius: "6px",
                        border: "1px solid #fca5a5",
                        fontFamily: "inherit",
                        fontSize: "13px",
                        resize: "vertical",
                        boxSizing: "border-box",
                      }}
                    />
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        fontSize: "11px",
                        color: "#7f1d1d",
                      }}
                    >
                      <span>Note: Any HTML tags will be automatically removed.</span>
                      <span>{rejectState.note.length} / 1000 characters</span>
                    </div>

                    {rejectState.error && (
                      <p
                        role="alert"
                        style={{
                          margin: "2px 0 0",
                          fontSize: "12px",
                          color: "#b91c1c",
                          fontWeight: 600,
                        }}
                      >
                        {rejectState.error}
                      </p>
                    )}

                    <div style={{ display: "flex", gap: "8px", marginTop: "4px" }}>
                      <button
                        className="button danger sm"
                        disabled={isSubmitting}
                        onClick={() => handleReject(item.id)}
                      >
                        Confirm Reject
                      </button>
                      <button
                        className="button subtle sm"
                        disabled={isSubmitting}
                        onClick={() => setRejectState(null)}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : isFollowingUp ? (
                  /* Follow-up Form with Optional Note & Character Counter */
                  <div
                    style={{
                      background: "#f0f9ff",
                      border: "1px solid #bae6fd",
                      borderRadius: "8px",
                      padding: "14px",
                      display: "flex",
                      flexDirection: "column",
                      gap: "8px",
                    }}
                  >
                    <label
                      htmlFor={`followup-note-${item.id}`}
                      style={{ fontSize: "13px", fontWeight: 700, color: "#0369a1" }}
                    >
                      Clinical follow-up note (optional):
                    </label>
                    <textarea
                      id={`followup-note-${item.id}`}
                      rows={3}
                      maxLength={1000}
                      value={followUpState.note}
                      placeholder="Note clinical follow-up details (e.g. teleconsultation outcome, dietary advice given)..."
                      onChange={(e) =>
                        setFollowUpState({
                          ...followUpState,
                          note: e.target.value,
                          error: null,
                        })
                      }
                      style={{
                        width: "100%",
                        padding: "8px 10px",
                        borderRadius: "6px",
                        border: "1px solid #7dd3fc",
                        fontFamily: "inherit",
                        fontSize: "13px",
                        resize: "vertical",
                        boxSizing: "border-box",
                      }}
                    />
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        fontSize: "11px",
                        color: "#0369a1",
                      }}
                    >
                      <span>Note: Any HTML tags will be automatically removed.</span>
                      <span>{followUpState.note.length} / 1000 characters</span>
                    </div>

                    <div style={{ display: "flex", gap: "8px", marginTop: "4px" }}>
                      <button
                        className="button primary sm"
                        disabled={isSubmitting}
                        onClick={() => handleFollowUp(item.id)}
                      >
                        Confirm Follow-up
                      </button>
                      <button
                        className="button subtle sm"
                        disabled={isSubmitting}
                        onClick={() => setFollowUpState(null)}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  /* Standard Toolbar per Item */
                  <div className="toolbar" style={{ display: "flex", gap: "10px", alignItems: "center" }}>
                    {item.status === "PENDING" && (
                      <>
                        {!item.isOfflineGuidance && (
                          <button
                            className="button primary sm"
                            disabled={submittingId !== null}
                            onClick={() => setConfirmApproveId(item.id)}
                          >
                            <Check size={16} aria-hidden="true" /> Approve
                          </button>
                        )}
                        {item.isOfflineGuidance ? (
                          <button
                            className="button primary sm"
                            disabled={submittingId !== null}
                            onClick={() =>
                              setFollowUpState({
                                id: item.id,
                                note: "",
                                error: null,
                              })
                            }
                          >
                            <Check size={16} aria-hidden="true" /> Mark followed up
                          </button>
                        ) : (
                          <button
                            className="button subtle sm"
                            disabled={submittingId !== null}
                            onClick={() =>
                              setRejectState({
                                id: item.id,
                                note: "",
                                error: null,
                              })
                            }
                          >
                            <X size={16} aria-hidden="true" /> Reject
                          </button>
                        )}
                      </>
                    )}

                    {item.status === "APPROVED" && (
                      <button
                        className="button subtle sm"
                        disabled={submittingId !== null}
                        onClick={() => setConfirmRevokeId(item.id)}
                      >
                        <RotateCcw size={16} aria-hidden="true" /> Revoke
                      </button>
                    )}

                    {item.status === "REJECTED" && (
                      <button
                        className="button subtle sm"
                        disabled={submittingId !== null}
                        onClick={() => setConfirmRevokeId(item.id)}
                      >
                        <RotateCcw size={16} aria-hidden="true" /> Reopen Review
                      </button>
                    )}
                  </div>
                )}
              </Card>
            );
          })
        ) : (
          /* Empty state for the current activeTab */
          <div
            className="empty-state-card"
            style={{
              background: "#fff",
              borderRadius: 14,
              border: "1px solid var(--line)",
              padding: "48px 20px",
              textAlign: "center",
            }}
          >
            <CheckCircle2 size={40} style={{ color: "var(--teal)", margin: "0 auto 12px" }} />
            <b style={{ fontSize: 16, display: "block" }}>
              {activeTab === "PENDING"
                ? "All caught up!"
                : activeTab === "APPROVED"
                ? "No approved items yet"
                : activeTab === "REJECTED"
                ? "No rejected items"
                : activeTab === "FOLLOWED_UP"
                ? "No followed-up items"
                : "No items"}
            </b>
            <p style={{ color: "var(--muted)", margin: "4px 0 0" }}>
              {activeTab === "PENDING"
                ? "There are no patient answers pending clinical review right now."
                : activeTab === "APPROVED"
                ? "Answers you approve will be listed here."
                : activeTab === "REJECTED"
                ? "Answers you reject will be listed here."
                : activeTab === "FOLLOWED_UP"
                ? "Items you mark as followed up will be listed here."
                : "There are no older items."}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
