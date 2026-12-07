import { useState, useEffect, useCallback, useMemo } from "react";
import { Link, useInRouterContext } from "react-router-dom";
import { api } from "../api";
import type { DoctorReviewItem } from "../types";
import {
  AdherenceRing,
  AlertIcon,
  ArrowIcon,
  CheckIcon,
  ChevronIcon,
  ClockIcon,
  CloseIcon,
  EmptyState,
  Pill,
  RotateCcwIcon,
  ShieldIcon,
  getConditionTone,
} from "../components/doctor";
import { BlurText, ClickSpark, DotGridBackground } from "@/components/motion";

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

function formatReviewTimestamp(value?: string | null): string {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value).slice(0, 16);
  return d.toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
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
  const inRouter = useInRouterContext();
  const [activeTab, setActiveTab] = useState<ReviewTab>("PENDING");
  const [reviews, setReviews] = useState<DoctorReviewItem[]>([]);
  const [tabCounts, setTabCounts] = useState<
    Record<"PENDING" | "APPROVED" | "REJECTED" | "FOLLOWED_UP", number>
  >({
    PENDING: 0,
    APPROVED: 0,
    REJECTED: 0,
    FOLLOWED_UP: 0,
  });
  const [patientFilter, setPatientFilter] = useState<string>("ALL");
  const [selectedItemId, setSelectedItemId] = useState<number | null>(null);
  const [snapshotCollapsed, setSnapshotCollapsed] = useState(false);
  const [patientSnapshots, setPatientSnapshots] = useState<Record<string, any>>({});
  const [guidelines, setGuidelines] = useState<any[]>([]);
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
      const res = await api<{
        items: DoctorReviewItem[];
        counts?: Record<"PENDING" | "APPROVED" | "REJECTED" | "FOLLOWED_UP", number>;
      }>(`/doctor/reviews?status=${tab}`);
      const list = res?.items || [];
      setReviews(list);
      if (res?.counts) {
        setTabCounts(res.counts);
      } else {
        setTabCounts((prev) => ({ ...prev, [tab]: list.length }));
      }
    } catch (err: any) {
      setFeedback({ text: translateError(err), type: "error" });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setConfirmApproveId(null);
    setConfirmRevokeId(null);
    setRejectState(null);
    setFollowUpState(null);
    setFeedback(null);
    setPatientFilter("ALL");
    setSelectedItemId(null);

    if (activeTab !== "LEGACY") {
      loadReviews(activeTab);
    }
  }, [activeTab, loadReviews]);

  useEffect(() => {
    let active = true;
    api<{ guidelines?: any[] }>("/doctor/guidelines")
      .then((res) => {
        if (active && Array.isArray(res?.guidelines)) {
          setGuidelines(res.guidelines);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const handleApprove = async (id: number) => {
    if (submittingId !== null) return;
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

  const handleReject = async (id: number) => {
    if (submittingId !== null) return;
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

  const handleRevoke = async (id: number) => {
    if (submittingId !== null) return;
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

  const handleFollowUp = async (id: number) => {
    if (submittingId !== null) return;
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

  const handleLegacySubmit = async (
    itemId: string | number,
    status: "VERIFIED" | "REJECTED",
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

  const legacyItems: any[] = Array.isArray(data?.items) ? data.items : [];

  const patientOptions = useMemo(() => {
    const source = activeTab === "LEGACY" ? legacyItems : reviews;
    const names = new Set<string>();
    for (const item of source) {
      const pName = item.patientName || item.patient_name;
      if (pName) names.add(String(pName));
    }
    return Array.from(names).sort();
  }, [activeTab, legacyItems, reviews]);

  const visibleReviews = useMemo(() => {
    if (patientFilter === "ALL") return reviews;
    return reviews.filter((r) => r.patientName === patientFilter);
  }, [reviews, patientFilter]);

  const visibleLegacy = useMemo(() => {
    if (patientFilter === "ALL") return legacyItems;
    return legacyItems.filter((x) => (x.patient_name || "Patient") === patientFilter);
  }, [legacyItems, patientFilter]);

  const focusedReview = useMemo(() => {
    if (activeTab === "LEGACY") return null;
    if (visibleReviews.length === 0) return null;
    return visibleReviews.find((r) => r.id === selectedItemId) || visibleReviews[0];
  }, [activeTab, visibleReviews, selectedItemId]);

  const snapshotPatientId = focusedReview?.patientId || null;

  useEffect(() => {
    if (!snapshotPatientId || patientSnapshots[snapshotPatientId]) return;
    let active = true;
    api(`/doctor/patients/${snapshotPatientId}`)
      .then((res) => {
        if (active && res?.patient) {
          setPatientSnapshots((prev) => ({ ...prev, [snapshotPatientId]: res }));
        }
      })
      .catch(() => {
        // Optional snapshot rail: omit missing data cleanly
      });
    return () => {
      active = false;
    };
  }, [snapshotPatientId, patientSnapshots]);

  const snapshotData = snapshotPatientId ? patientSnapshots[snapshotPatientId] : null;
  const snapshotLogs: any[] = Array.isArray(snapshotData?.logs) ? snapshotData.logs : [];
  const latestBpLog = [...snapshotLogs]
    .reverse()
    .find((l) => Number(l?.systolic) > 0 && Number(l?.diastolic) > 0);
  const latestAdhLog = [...snapshotLogs]
    .reverse()
    .find((l) => Number.isFinite(Number(l?.adherence)));
  const latestGlucoseLog = [...snapshotLogs]
    .reverse()
    .find((l) => Number(l?.glucose) > 0);

  const snapshotConditions: string[] = Array.isArray(snapshotData?.patient?.conditions)
    ? snapshotData.patient.conditions
    : Array.isArray(focusedReview?.patientConditions)
      ? focusedReview.patientConditions
      : [];

  const resolvedSodiumLimit = useMemo(() => {
    if (snapshotConditions.length === 0 || guidelines.length === 0) return null;
    const matched = guidelines
      .filter((g) =>
        snapshotConditions.some(
          (c) => String(c).toUpperCase() === String(g.condition).toUpperCase(),
        ),
      )
      .map((g) => Number(g.maxSodiumMgPerDay))
      .filter((v) => Number.isFinite(v) && v > 0);
    return matched.length > 0 ? Math.min(...matched) : null;
  }, [snapshotConditions, guidelines]);

  return (
    <div className="doc-page relative">
      <DotGridBackground className="nx-dotgrid-layer" opacity={0.1} style={{ zIndex: 0 }} />
      <header className="doc-page-header relative z-[1]">
        <div>
          <BlurText
            as="h1"
            text="Clinical Review Queue"
            className="doc-page-title font-['Fraunces','Crimson_Pro',Georgia,serif]"
          />
          <p className="doc-page-subtitle">
            Triage AI-drafted nutrition answers flagged for safety before they reach patients.
          </p>
        </div>
      </header>

      {/* Filter Toolbar */}
      <div className="doc-queue-toolbar">
        <div
          className="doc-queue-tabs"
          role="tablist"
          aria-label="Doctor review queue status filters"
        >
          {(
            [
              { key: "PENDING", id: "tab-pending", label: "Pending", count: tabCounts.PENDING },
              { key: "APPROVED", id: "tab-approved", label: "Approved", count: tabCounts.APPROVED },
              { key: "REJECTED", id: "tab-rejected", label: "Rejected", count: tabCounts.REJECTED },
              {
                key: "FOLLOWED_UP",
                id: "tab-followed_up",
                label: "Followed up",
                count: tabCounts.FOLLOWED_UP,
              },
              { key: "LEGACY", id: "tab-legacy", label: "Older items", count: legacyItems.length },
            ] as const
          ).map((tab) => (
            <button
              key={tab.key}
              type="button"
              role="tab"
              id={tab.id}
              aria-selected={activeTab === tab.key}
              aria-controls="review-panel"
              className={`doc-queue-tab ${activeTab === tab.key ? "selected" : ""}`}
              onClick={() => setActiveTab(tab.key)}
            >
              <span>{tab.label}</span>
              <span className="doc-tab-count">{tab.count}</span>
            </button>
          ))}
        </div>

        <label className="doc-patient-select-wrap">
          <span className="sr-only">Filter by patient</span>
          <select
            aria-label="Filter by patient"
            className="doc-patient-select"
            value={patientFilter}
            onChange={(e) => setPatientFilter(e.target.value)}
          >
            <option value="ALL">All patients</option>
            {patientOptions.map((pName) => (
              <option key={pName} value={pName}>
                {pName}
              </option>
            ))}
          </select>
        </label>
      </div>

      {/* Screen-reader and visible feedback banner */}
      <div role="status" aria-live="polite">
        {feedback && (
          <div className={`doc-feedback-banner is-${feedback.type}`}>
            {feedback.type === "error" ? (
              <AlertIcon size={16} />
            ) : feedback.type === "success" ? (
              <CheckIcon size={16} />
            ) : (
              <ClockIcon size={16} />
            )}
            <span>{feedback.text}</span>
            {feedback.type === "error" && activeTab !== "LEGACY" && (
              <button
                type="button"
                className="doc-btn-outline doc-row-btn-sm ml-auto"
                onClick={() => void loadReviews(activeTab)}
              >
                Retry
              </button>
            )}
          </div>
        )}
      </div>

      {/* Split View: Main Review Panel + Collapsible Patient Snapshot */}
      <div className={focusedReview ? "doc-queue-split" : "doc-queue-main"}>
        <div className="doc-queue-main">
          <div
            id="review-panel"
            role="tabpanel"
            aria-labelledby={`tab-${activeTab.toLowerCase()}`}
            className="doc-queue-list"
          >
            {activeTab === "LEGACY" ? (
              visibleLegacy.length > 0 ? (
                visibleLegacy.map((x: any) => (
                  <article className="doc-review-card" key={x.id}>
                    <div className="doc-review-card-head">
                      <div className="doc-review-author">
                        <AdherenceRing name={x.patient_name || "Patient"} size="sm" />
                        <div className="doc-review-author-meta">
                          <span className="doc-review-patient">
                            {x.patient_name || "Patient"}
                          </span>
                          <span className="doc-review-date">
                            {x.created_at?.slice(0, 10) || ""}
                          </span>
                        </div>
                      </div>
                      {x.user_id &&
                        (inRouter ? (
                          <Link
                            to={`/doctor/patients/${x.user_id}`}
                            className="doc-view-patient-link"
                          >
                            View patient <ChevronIcon size={14} />
                          </Link>
                        ) : (
                          <a
                            href={`/doctor/patients/${x.user_id}`}
                            className="doc-view-patient-link"
                          >
                            View patient <ChevronIcon size={14} />
                          </a>
                        ))}
                    </div>

                    <div className="doc-qa-thread">
                      <div className="doc-qa-bubble is-patient">
                        <span className="doc-qa-label">PATIENT QUESTION</span>
                        <div className="doc-qa-text">{x.question || "Patient inquiry"}</div>
                      </div>

                      <div className="doc-qa-bubble is-assistant">
                        <span className="doc-qa-label">AI ANSWER</span>
                        <div className="review-answer doc-qa-text">{x.answer}</div>
                      </div>
                    </div>

                    <div className="doc-review-actions">
                      <button
                        type="button"
                        className="doc-btn-primary"
                        disabled={submittingId !== null}
                        onClick={() => handleLegacySubmit(x.id, "VERIFIED")}
                      >
                        <CheckIcon size={15} /> Approve
                      </button>
                      <button
                        type="button"
                        className="doc-btn-outline"
                        disabled={submittingId !== null}
                        onClick={() => handleLegacySubmit(x.id, "REJECTED")}
                      >
                        <CloseIcon size={15} /> Reject
                      </button>
                    </div>
                  </article>
                ))
              ) : (
                <div className="doc-surface">
                  <EmptyState
                    icon={<CheckIcon size={20} />}
                    title="No older items"
                    description="There are no legacy queue items awaiting review."
                  />
                </div>
              )
            ) : loading ? (
              <div
                className="space-y-4"
                role="status"
                aria-live="polite"
                data-testid="doctor-queue-skeleton"
              >
                <span className="sr-only">Loading reviews…</span>
                {[0, 1].map((i) => (
                  <div className="nx-skeleton-panel" key={i}>
                    <div className="nx-skeleton-block h-5 w-48" />
                    <div className="nx-skeleton-block h-14 w-full" />
                    <div className="nx-skeleton-block h-20 w-full" />
                  </div>
                ))}
              </div>
            ) : visibleReviews.length > 0 ? (
              visibleReviews.map((item) => {
                const friendlyReason = getFriendlyReason(item.primaryReason);
                const isSubmitting = submittingId === item.id;
                const isConfirmingApprove = confirmApproveId === item.id;
                const isConfirmingRevoke = confirmRevokeId === item.id;
                const isRejecting = rejectState?.id === item.id;
                const isFollowingUp = followUpState?.id === item.id;
                const conditions = Array.isArray(item.patientConditions)
                  ? item.patientConditions
                  : [];
                const isFocused = focusedReview?.id === item.id;

                return (
                  <article
                    className={`doc-review-card ${isFocused ? "is-focused" : ""}`}
                    key={item.id}
                    onClick={() => setSelectedItemId(item.id)}
                  >
                    <div className="doc-review-card-head">
                      <div className="doc-review-author">
                        <AdherenceRing name={item.patientName} size="sm" />
                        <div className="doc-review-author-meta">
                          <div className="doc-review-patient-row">
                            <span className="doc-review-patient">{item.patientName}</span>
                            {conditions.map((cond) => (
                              <Pill key={cond} tone={getConditionTone(cond)}>
                                {cond.replace(/_/g, " ")}
                              </Pill>
                            ))}
                            <Pill
                              tone={
                                item.status === "APPROVED"
                                  ? "mint"
                                  : item.status === "REJECTED"
                                    ? "sos"
                                    : item.status === "FOLLOWED_UP"
                                      ? "diabetes"
                                      : "amber"
                              }
                            >
                              {item.status === "APPROVED"
                                ? "Doctor Approved"
                                : item.status === "REJECTED"
                                  ? "Rejected"
                                  : item.status === "FOLLOWED_UP"
                                    ? "Followed Up"
                                    : "Pending Review"}
                            </Pill>
                          </div>
                          {item.createdAt && (
                            <span className="doc-review-date">
                              Asked {formatReviewTimestamp(item.createdAt)} · via Nutrition Assistant
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="doc-review-head-right">
                        <Pill tone="sos" dot>
                          Flag: {friendlyReason}
                        </Pill>
                        {item.patientId &&
                          (inRouter ? (
                            <Link
                              to={`/doctor/patients/${item.patientId}`}
                              className="doc-view-patient-link"
                            >
                              View patient <ChevronIcon size={14} />
                            </Link>
                          ) : (
                            <a
                              href={`/doctor/patients/${item.patientId}`}
                              className="doc-view-patient-link"
                            >
                              View patient <ChevronIcon size={14} />
                            </a>
                          ))}
                      </div>
                    </div>

                    <div className="doc-qa-thread">
                      <div className="doc-qa-bubble is-patient">
                        <span className="doc-qa-label">PATIENT QUESTION</span>
                        <div className="doc-qa-text">
                          {item.question || "Patient inquiry"}
                        </div>
                      </div>

                      <div className="doc-qa-bubble is-assistant">
                        <span className="doc-qa-label">
                          {item.status === "PENDING"
                            ? "AI DRAFTED ANSWER · NOT YET SENT"
                            : "AI ANSWER"}
                        </span>
                        <div className="review-answer doc-qa-text">{item.answer}</div>
                      </div>
                    </div>

                    {(item.joinedReasons || item.primaryReason) && (
                      <div className="doc-why-flagged">
                        <AlertIcon size={16} className="doc-why-flagged-icon" />
                        <div className="doc-why-flagged-body">
                          <strong>Why flagged</strong>
                          <span>
                            {item.joinedReasons && item.joinedReasons !== item.primaryReason
                              ? `${friendlyReason} (${item.joinedReasons})`
                              : friendlyReason}
                          </span>
                        </div>
                      </div>
                    )}

                    {item.latestEvent && (
                      <div className="doc-audit-box">
                        <div className="doc-audit-head">
                          Latest action:{" "}
                          <span className="doc-audit-action">
                            {item.latestEvent.action === "APPROVE"
                              ? "Approved"
                              : item.latestEvent.action === "REJECT"
                                ? "Rejected"
                                : item.latestEvent.action === "FOLLOW_UP"
                                  ? "Followed Up"
                                  : "Revoked"}
                          </span>
                          {" · "}
                          <span className="doc-audit-time">
                            {item.latestEvent.createdAt?.slice(0, 16).replace("T", " ")}
                          </span>
                        </div>
                        {item.latestEvent.note && (
                          <div className="doc-audit-note">
                            <strong>Doctor note: </strong>
                            {item.latestEvent.note}
                          </div>
                        )}
                      </div>
                    )}

                    {item.isOfflineGuidance && (
                      <div
                        className="doc-offline-notice"
                        data-testid="offline-guidance-notice"
                      >
                        <AlertIcon size={16} />
                        <span>
                          Patient asked this while the assistant was offline. Please follow up.
                        </span>
                      </div>
                    )}

                    {isConfirmingApprove ? (
                      <div className="doc-confirm-panel is-approve">
                        <span>
                          Are you sure you want to approve this advice for the patient?
                        </span>
                        <div className="doc-confirm-actions">
                          <ClickSpark>
                            <button
                              type="button"
                              className="doc-btn-primary"
                              disabled={isSubmitting}
                              onClick={() => handleApprove(item.id)}
                            >
                              Confirm Approve
                            </button>
                          </ClickSpark>
                          <button
                            type="button"
                            className="doc-btn-outline"
                            disabled={isSubmitting}
                            onClick={() => setConfirmApproveId(null)}
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : isConfirmingRevoke ? (
                      <div className="doc-confirm-panel is-revoke">
                        <span>
                          Are you sure you want to revoke approval? This item will return to Pending review.
                        </span>
                        <div className="doc-confirm-actions">
                          <button
                            type="button"
                            className="doc-btn-danger-soft"
                            disabled={isSubmitting}
                            onClick={() => handleRevoke(item.id)}
                          >
                            Confirm Revoke
                          </button>
                          <button
                            type="button"
                            className="doc-btn-outline"
                            disabled={isSubmitting}
                            onClick={() => setConfirmRevokeId(null)}
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : isRejecting ? (
                      <div className="doc-note-panel is-reject">
                        <label htmlFor={`reject-note-${item.id}`}>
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
                        />
                        <div className="doc-note-meta">
                          <span>Note: Any HTML tags will be automatically removed.</span>
                          <span>{rejectState.note.length} / 1000 characters</span>
                        </div>
                        {rejectState.error && (
                          <p role="alert" className="doc-note-error">
                            {rejectState.error}
                          </p>
                        )}
                        <div className="doc-confirm-actions">
                          <button
                            type="button"
                            className="doc-btn-danger-soft"
                            disabled={isSubmitting}
                            onClick={() => handleReject(item.id)}
                          >
                            Confirm Reject
                          </button>
                          <button
                            type="button"
                            className="doc-btn-outline"
                            disabled={isSubmitting}
                            onClick={() => setRejectState(null)}
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : isFollowingUp ? (
                      <div className="doc-note-panel is-followup">
                        <label htmlFor={`followup-note-${item.id}`}>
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
                        />
                        <div className="doc-note-meta">
                          <span>Note: Any HTML tags will be automatically removed.</span>
                          <span>{followUpState.note.length} / 1000 characters</span>
                        </div>
                        <div className="doc-confirm-actions">
                          <button
                            type="button"
                            className="doc-btn-primary"
                            disabled={isSubmitting}
                            onClick={() => handleFollowUp(item.id)}
                          >
                            Confirm Follow-up
                          </button>
                          <button
                            type="button"
                            className="doc-btn-outline"
                            disabled={isSubmitting}
                            onClick={() => setFollowUpState(null)}
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="doc-review-actions">
                        {item.status === "PENDING" && (
                          <>
                            {!item.isOfflineGuidance && (
                              <ClickSpark>
                                <button
                                  type="button"
                                  className="doc-btn-primary"
                                  disabled={submittingId !== null}
                                  onClick={() => setConfirmApproveId(item.id)}
                                >
                                  <CheckIcon size={15} /> Approve
                                </button>
                              </ClickSpark>
                            )}
                            {item.isOfflineGuidance ? (
                              <button
                                type="button"
                                className="doc-btn-primary"
                                disabled={submittingId !== null}
                                onClick={() =>
                                  setFollowUpState({
                                    id: item.id,
                                    note: "",
                                    error: null,
                                  })
                                }
                              >
                                <CheckIcon size={15} /> Mark followed up
                              </button>
                            ) : (
                              <button
                                type="button"
                                className="doc-btn-danger-soft"
                                disabled={submittingId !== null}
                                onClick={() =>
                                  setRejectState({
                                    id: item.id,
                                    note: "",
                                    error: null,
                                  })
                                }
                              >
                                <CloseIcon size={15} /> Reject
                              </button>
                            )}
                          </>
                        )}

                        {item.status === "APPROVED" && (
                          <button
                            type="button"
                            className="doc-btn-outline"
                            disabled={submittingId !== null}
                            onClick={() => setConfirmRevokeId(item.id)}
                          >
                            <RotateCcwIcon size={15} /> Revoke
                          </button>
                        )}

                        {item.status === "REJECTED" && (
                          <button
                            type="button"
                            className="doc-btn-outline"
                            disabled={submittingId !== null}
                            onClick={() => setConfirmRevokeId(item.id)}
                          >
                            <RotateCcwIcon size={15} /> Reopen Review
                          </button>
                        )}
                      </div>
                    )}
                  </article>
                );
              })
            ) : (
              <div className="doc-surface">
                <EmptyState
                  icon={<ShieldIcon size={20} />}
                  title={
                    activeTab === "PENDING"
                      ? "All caught up!"
                      : activeTab === "APPROVED"
                        ? "No approved items yet"
                        : activeTab === "REJECTED"
                          ? "No rejected items"
                          : activeTab === "FOLLOWED_UP"
                            ? "No followed-up items"
                            : "No items"
                  }
                  description={
                    activeTab === "PENDING"
                      ? "There are no patient answers pending clinical review right now."
                      : activeTab === "APPROVED"
                        ? "Answers you approve will be listed here."
                        : activeTab === "REJECTED"
                          ? "Answers you reject will be listed here."
                          : activeTab === "FOLLOWED_UP"
                            ? "Items you mark as followed up will be listed here."
                            : "There are no older items."
                  }
                />
              </div>
            )}
          </div>
        </div>

        {focusedReview && (
          <aside className="doc-snapshot-rail" aria-label="Patient snapshot">
            <div className="doc-snapshot-head">
              <h2>Patient snapshot</h2>
              <button
                type="button"
                className="doc-snapshot-toggle"
                aria-expanded={!snapshotCollapsed}
                onClick={() => setSnapshotCollapsed((v) => !v)}
              >
                {snapshotCollapsed ? "Expand" : "Collapse"}
                <ChevronIcon direction={snapshotCollapsed ? "down" : "up"} size={14} />
              </button>
            </div>

            {!snapshotCollapsed && (
              <>
                {snapshotConditions.length > 0 && (
                  <div className="doc-detail-pills">
                    {snapshotConditions.map((cond) => (
                      <Pill key={cond} tone={getConditionTone(cond)}>
                        {cond.replace(/_/g, " ")}
                      </Pill>
                    ))}
                  </div>
                )}

                <dl className="doc-snapshot-rows">
                  {latestBpLog && (
                    <div className="doc-snapshot-row">
                      <dt>Blood pressure</dt>
                      <dd className={Number(latestBpLog.systolic) >= 140 ? "is-warn" : ""}>
                        {latestBpLog.systolic}/{latestBpLog.diastolic} mmHg
                      </dd>
                    </div>
                  )}
                  {latestAdhLog && (
                    <div className="doc-snapshot-row">
                      <dt>Adherence</dt>
                      <dd className={Number(latestAdhLog.adherence) < 85 ? "is-sos" : ""}>
                        {Math.round(Number(latestAdhLog.adherence))}%
                      </dd>
                    </div>
                  )}
                  {latestGlucoseLog && (
                    <div className="doc-snapshot-row">
                      <dt>Glucose</dt>
                      <dd>{Math.round(Number(latestGlucoseLog.glucose))} mg/dL</dd>
                    </div>
                  )}
                  {resolvedSodiumLimit !== null && (
                    <div className="doc-snapshot-row">
                      <dt>Sodium limit</dt>
                      <dd>{resolvedSodiumLimit.toLocaleString()} mg/day</dd>
                    </div>
                  )}
                </dl>

                {focusedReview.patientId &&
                  (inRouter ? (
                    <Link
                      to={`/doctor/patients/${focusedReview.patientId}`}
                      className="doc-view-patient-link"
                    >
                      Open full chart <ArrowIcon size={13} />
                    </Link>
                  ) : (
                    <a
                      href={`/doctor/patients/${focusedReview.patientId}`}
                      className="doc-view-patient-link"
                    >
                      Open full chart <ArrowIcon size={13} />
                    </a>
                  ))}
              </>
            )}
          </aside>
        )}
      </div>
    </div>
  );
}
