import { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  Check,
  Cpu,
  Database,
  FileText,
  Globe,
  Megaphone,
  RotateCcw,
  Search,
  Settings,
  ShieldCheck,
  Timer,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { api } from "../api";
import {
  formatAuditEvent,
  parseUtcDate,
  type ActivityCategory,
  type AuditEventItem,
} from "../components/admin/adminActivityUtils";
import { AnimatedList, BlurText, type AnimatedListEntry } from "@/components/motion";

function formatDayHeading(dt: Date): string {
  return dt
    .toLocaleDateString("en-US", {
      weekday: "short",
      month: "short",
      day: "numeric",
    })
    .toUpperCase();
}

function formatEventTime(dt: Date): string {
  return dt.toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
  });
}

export function AdminPanel({
  data,
  refresh,
  notify,
}: {
  data: any;
  refresh: () => void;
  notify: (s: string) => void;
}) {
  const cfg = data?.config || {};
  const [bannerText, setBannerText] = useState(String(cfg.maintenanceBanner || ""));
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [activitySearch, setActivitySearch] = useState("");
  const [activityCategory, setActivityCategory] = useState<ActivityCategory>("All");
  const [resetModalOpen, setResetModalOpen] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [panelFeedback, setPanelFeedback] = useState<{
    kind: "success" | "error";
    text: string;
  } | null>(null);

  useEffect(() => {
    setBannerText(String(cfg.maintenanceBanner || ""));
  }, [cfg.maintenanceBanner]);

  const saveConfigPatch = async (patch: Record<string, string>, keyLabel: string, successMsg = "Configuration saved") => {
    setSavingKey(keyLabel);
    try {
      await api("/admin/config", {
        method: "PUT",
        body: JSON.stringify(patch),
      });
      setPanelFeedback({ kind: "success", text: successMsg });
      notify(successMsg);
      refresh();
    } catch (e) {
      const msg = (e as Error).message;
      setPanelFeedback({ kind: "error", text: msg });
      notify(msg);
    } finally {
      setSavingKey(null);
    }
  };

  const aiEnabled = cfg.aiEngineEnabled !== "false";
  const autoVerifyEnabled = cfg.autoVerifyGuidelineMatches !== "false";
  const externalApisEnabled = cfg.externalApisEnabled === "true";
  const sosSeconds = Math.max(0, Math.min(120, Number(cfg.sosCountdownSeconds ?? 5) || 0));
  const bannerDirty = bannerText !== String(cfg.maintenanceBanner || "");

  const migrations = useMemo(() => {
    return Object.entries(cfg)
      .filter(([key]) => key.startsWith("migration_"))
      .sort(([a], [b]) => a.localeCompare(b));
  }, [cfg]);

  const verified = Number(data?.verified || 0);
  const pending = Number(data?.pending || 0);
  const rejected = Number(data?.rejected || 0);
  const totalReviews = Math.max(1, verified + pending + rejected);

  const auditList: AuditEventItem[] = Array.isArray(data?.audit) ? data.audit : [];
  const filteredAudit = useMemo(() => {
    const q = activitySearch.trim().toLowerCase();
    return auditList.filter((ev) => {
      const info = formatAuditEvent(ev);
      if (activityCategory !== "All" && info.category !== activityCategory) return false;
      if (!q) return true;
      return `${info.title} ${info.actor} ${info.target} ${ev.action}`
        .toLowerCase()
        .includes(q);
    });
  }, [auditList, activitySearch, activityCategory]);

  const groupedAudit = useMemo(() => {
    const groups: Array<{ dayKey: string; label: string; items: Array<{ event: AuditEventItem; dt: Date; info: ReturnType<typeof formatAuditEvent> }> }> = [];
    const map = new Map<string, typeof groups[number]>();
    for (const ev of filteredAudit) {
      const dt = parseUtcDate(ev.created_at);
      const dayKey = `${dt.getFullYear()}-${dt.getMonth()}-${dt.getDate()}`;
      let group = map.get(dayKey);
      if (!group) {
        group = { dayKey, label: formatDayHeading(dt), items: [] };
        map.set(dayKey, group);
        groups.push(group);
      }
      group.items.push({ event: ev, dt, info: formatAuditEvent(ev) });
    }
    return groups;
  }, [filteredAudit]);

  const deletionRequests: any[] = Array.isArray(data?.deletionRequests) ? data.deletionRequests : [];

  const handleResetDemo = async () => {
    setResetting(true);
    try {
      const res = await api("/admin/reset-demo", { method: "POST", body: "{}" });
      setResetModalOpen(false);
      const okMsg = res?.message || "Demo data restored";
      setPanelFeedback({ kind: "success", text: okMsg });
      notify(okMsg);
      refresh();
    } catch (e) {
      const errMsg = (e as Error).message;
      setPanelFeedback({ kind: "error", text: errMsg });
      notify(errMsg);
    } finally {
      setResetting(false);
    }
  };

  const handleResolveDeletion = async (id: number, status: "RESOLVED" | "DISMISSED") => {
    try {
      await api(`/admin/deletion-requests/${id}/resolve`, {
        method: "POST",
        body: JSON.stringify({ status }),
      });
      const okMsg =
        status === "RESOLVED" ? "Deletion request resolved" : "Deletion request dismissed";
      setPanelFeedback({ kind: "success", text: okMsg });
      notify(okMsg);
      refresh();
    } catch (e) {
      const errMsg = (e as Error).message;
      setPanelFeedback({ kind: "error", text: errMsg });
      notify(errMsg);
    }
  };

  if (!data) {
    return (
      <div className="adm-page">
        <div
          className="space-y-4"
          role="status"
          aria-live="polite"
          data-testid="admin-config-skeleton"
        >
          <span className="sr-only">Loading system settings…</span>
          <div className="nx-skeleton-panel">
            <div className="nx-skeleton-block h-8 w-48" />
            <div className="nx-skeleton-block h-4 w-72 max-w-full" />
          </div>
          <div className="adm-settings-grid">
            <div className="nx-skeleton-panel min-h-[280px]">
              <div className="nx-skeleton-block h-12 w-full" />
              <div className="nx-skeleton-block h-12 w-full" />
              <div className="nx-skeleton-block h-12 w-full" />
            </div>
            <div className="nx-skeleton-panel min-h-[280px]">
              <div className="nx-skeleton-block h-12 w-full" />
              <div className="nx-skeleton-block h-28 w-full" />
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (data?.error) {
    return (
      <div className="adm-page">
        <div className="adm-card p-6 text-center space-y-2" role="alert" data-testid="admin-config-error">
          <AlertCircle size={24} className="mx-auto text-[var(--nx-sos)]" aria-hidden="true" />
          <h2 className="text-base font-bold text-[var(--nx-ink)] m-0">Could not load system settings</h2>
          <p className="text-xs text-[var(--nx-ink-muted)] m-0">{String(data.error)}</p>
          <button type="button" className="adm-btn primary" onClick={refresh}>
            Retry
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="adm-page">
      <div className="adm-page-header">
        <div>
          <div className="adm-eyebrow">PLATFORM</div>
          <BlurText as="h1" text="System settings" className="adm-page-title" />
          <p className="adm-page-subtitle">
            Configure the AI engine and platform behaviour, and review administrator activity.
          </p>
        </div>
        <button
          type="button"
          className="adm-btn outline"
          onClick={() => setResetModalOpen(true)}
        >
          <RotateCcw size={15} /> Reset demo data
        </button>
      </div>

      {panelFeedback && (
        <div
          className={`nx-inline-feedback ${panelFeedback.kind === "error" ? "is-error" : "is-success"} !mb-0`}
          role={panelFeedback.kind === "error" ? "alert" : "status"}
          data-testid="admin-config-feedback"
        >
          <span>{panelFeedback.text}</span>
          <button
            type="button"
            className="button subtle small"
            onClick={() => setPanelFeedback(null)}
          >
            Dismiss
          </button>
        </div>
      )}

      <div className="adm-settings-grid">
        <div className="adm-settings-col">
          <section className="adm-card">
            <div className="adm-card-head">
              <div className="adm-card-title-wrap">
                <span className="adm-kpi-icon mint">
                  <Settings size={18} />
                </span>
                <div>
                  <h2>System &amp; AI configuration</h2>
                  <p>Validated settings applied to patient, doctor and admin portals</p>
                </div>
              </div>
            </div>

            <div className="adm-setting-row">
              <div className="adm-setting-main">
                <span className="adm-kpi-icon purple">
                  <Cpu size={17} />
                </span>
                <div>
                  <div className="adm-setting-title-line">
                    <b>AI guidance engine</b>
                    <code className="adm-code-key">aiEngineEnabled</code>
                  </div>
                  <div className="adm-setting-desc">
                    Patients can ask the AI health companion questions in the patient portal.
                  </div>
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={aiEnabled}
                aria-label="Toggle AI guidance engine"
                disabled={savingKey === "aiEngineEnabled"}
                className={`adm-switch ${aiEnabled ? "on" : ""}`}
                onClick={() =>
                  saveConfigPatch(
                    { aiEngineEnabled: aiEnabled ? "false" : "true" },
                    "aiEngineEnabled",
                    `AI guidance engine ${aiEnabled ? "disabled" : "enabled"}`,
                  )
                }
              >
                <span className="adm-switch-thumb" />
              </button>
            </div>

            <div className="adm-setting-row">
              <div className="adm-setting-main">
                <span className="adm-kpi-icon mint">
                  <ShieldCheck size={17} />
                </span>
                <div>
                  <div className="adm-setting-title-line">
                    <b>Auto-verify guideline matches</b>
                    <code className="adm-code-key">autoVerifyGuidelineMatches</code>
                  </div>
                  <div className="adm-setting-desc">
                    Answers that match approved clinical guidelines skip the doctor review queue.
                  </div>
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={autoVerifyEnabled}
                aria-label="Toggle auto-verify guideline matches"
                disabled={savingKey === "autoVerifyGuidelineMatches"}
                className={`adm-switch ${autoVerifyEnabled ? "on" : ""}`}
                onClick={() =>
                  saveConfigPatch(
                    { autoVerifyGuidelineMatches: autoVerifyEnabled ? "false" : "true" },
                    "autoVerifyGuidelineMatches",
                    `Auto-verify ${autoVerifyEnabled ? "disabled" : "enabled"}`,
                  )
                }
              >
                <span className="adm-switch-thumb" />
              </button>
            </div>

            <div className="adm-setting-row">
              <div className="adm-setting-main">
                <span className="adm-kpi-icon blue">
                  <Globe size={17} />
                </span>
                <div>
                  <div className="adm-setting-title-line">
                    <b>External APIs</b>
                    <code className="adm-code-key">externalApisEnabled</code>
                  </div>
                  <div className="adm-setting-desc">
                    Allow third-party nutrition and food databases to enrich meal logs.
                  </div>
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={externalApisEnabled}
                aria-label="Toggle External APIs"
                disabled={savingKey === "externalApisEnabled"}
                className={`adm-switch ${externalApisEnabled ? "on" : ""}`}
                onClick={() =>
                  saveConfigPatch(
                    { externalApisEnabled: externalApisEnabled ? "false" : "true" },
                    "externalApisEnabled",
                    `External APIs ${externalApisEnabled ? "disabled" : "enabled"}`,
                  )
                }
              >
                <span className="adm-switch-thumb" />
              </button>
            </div>

            <div className="adm-setting-row">
              <div className="adm-setting-main">
                <span className="adm-kpi-icon coral">
                  <Timer size={17} />
                </span>
                <div>
                  <div className="adm-setting-title-line">
                    <b>SOS countdown</b>
                    <code className="adm-code-key">sosCountdownSeconds</code>
                  </div>
                  <div className="adm-setting-desc">
                    Seconds a patient has to cancel before an SOS alert is sent to their care team.
                  </div>
                </div>
              </div>
              <div className="adm-stepper" role="group" aria-label="SOS countdown seconds">
                <button
                  type="button"
                  aria-label="Decrease SOS countdown"
                  disabled={sosSeconds <= 0 || savingKey === "sosCountdownSeconds"}
                  onClick={() =>
                    saveConfigPatch(
                      { sosCountdownSeconds: String(Math.max(0, sosSeconds - 1)) },
                      "sosCountdownSeconds",
                    )
                  }
                >
                  −
                </button>
                <span>{sosSeconds} sec</span>
                <button
                  type="button"
                  aria-label="Increase SOS countdown"
                  disabled={sosSeconds >= 120 || savingKey === "sosCountdownSeconds"}
                  onClick={() =>
                    saveConfigPatch(
                      { sosCountdownSeconds: String(Math.min(120, sosSeconds + 1)) },
                      "sosCountdownSeconds",
                    )
                  }
                >
                  +
                </button>
              </div>
            </div>

            <div className="adm-setting-row vertical">
              <div className="adm-setting-main">
                <span className="adm-kpi-icon amber">
                  <Megaphone size={17} />
                </span>
                <div>
                  <div className="adm-setting-title-line">
                    <b>Maintenance banner</b>
                    <code className="adm-code-key">maintenanceBanner</code>
                  </div>
                  <div className="adm-setting-desc">
                    Shown at the top of every portal. Leave empty to hide.
                  </div>
                </div>
              </div>
              <form
                className="adm-banner-input-row"
                onSubmit={(e) => {
                  e.preventDefault();
                  saveConfigPatch(
                    { maintenanceBanner: bannerText.trim() },
                    "maintenanceBanner",
                    bannerText.trim() ? "Maintenance banner updated" : "Maintenance banner cleared",
                  );
                }}
              >
                <input
                  className="adm-banner-input"
                  aria-label="Maintenance banner"
                  placeholder="e.g. Scheduled maintenance Sunday 02:00–03:00 IST"
                  value={bannerText}
                  onChange={(e) => setBannerText(e.target.value)}
                />
                {bannerDirty && (
                  <button
                    type="submit"
                    className="adm-btn primary"
                    disabled={savingKey === "maintenanceBanner"}
                  >
                    Save
                  </button>
                )}
              </form>
            </div>

            {migrations.length > 0 && (
              <div className="adm-migrations">
                <div className="adm-migrations-label">DATA MIGRATIONS</div>
                {migrations.map(([key, val]) => (
                  <div className="adm-migration-row" key={key}>
                    <span className="adm-migration-name">
                      <Database size={14} style={{ color: "var(--nx-ink-muted)" }} />
                      {key}
                    </span>
                    <span className="adm-done-pill">
                      <Check size={12} /> {String(val) === "done" ? "Done" : String(val)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="adm-card">
            <div className="adm-card-head">
              <div className="adm-card-title-wrap">
                <span className="adm-kpi-icon coral">
                  <Trash2 size={17} />
                </span>
                <div>
                  <h2>Pending account deletion requests</h2>
                  <p>Patients who asked to delete their data from the patient portal</p>
                </div>
              </div>
            </div>

            {deletionRequests.length === 0 ? (
              <div className="adm-empty-dashed">
                <span className="adm-empty-check">
                  <Check size={16} />
                </span>
                <span>No pending deletion requests.</span>
              </div>
            ) : (
              <div>
                {deletionRequests.map((req) => (
                  <div key={req.id} className="adm-del-item">
                    <div>
                      <b>
                        {req.name} · {req.email}
                      </b>
                      <small>
                        Requested {parseUtcDate(req.created_at).toLocaleString()}. Verify identity
                        and complete the deletion workflow.
                      </small>
                    </div>
                    <div style={{ display: "flex", gap: 8 }}>
                      <button
                        type="button"
                        className="adm-btn outline"
                        onClick={() => handleResolveDeletion(req.id, "DISMISSED")}
                      >
                        Dismiss
                      </button>
                      <button
                        type="button"
                        className="adm-btn primary"
                        onClick={() => handleResolveDeletion(req.id, "RESOLVED")}
                      >
                        Mark resolved
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        <div className="adm-settings-col">
          <section className="adm-card">
            <div className="adm-card-head">
              <div className="adm-card-title-wrap">
                <span className="adm-kpi-icon purple">
                  <ShieldCheck size={18} />
                </span>
                <div>
                  <h2>AI answer reviews</h2>
                  <p>Doctor decisions on AI guidance</p>
                </div>
              </div>
            </div>
            <div className="adm-card-body">
              <div className="adm-review-bar" aria-label="AI answer review proportions">
                {verified > 0 && (
                  <div
                    className="adm-review-seg verified"
                    style={{ width: `${(verified / totalReviews) * 100}%` }}
                  />
                )}
                {pending > 0 && (
                  <div
                    className="adm-review-seg pending"
                    style={{ width: `${(pending / totalReviews) * 100}%` }}
                  />
                )}
                {rejected > 0 && (
                  <div
                    className="adm-review-seg rejected"
                    style={{ width: `${(rejected / totalReviews) * 100}%` }}
                  />
                )}
              </div>

              <div className="adm-review-tiles">
                <div className="adm-review-tile">
                  <span>
                    <i className="adm-swatch verified" /> Verified
                  </span>
                  <strong>{verified}</strong>
                </div>
                <div className="adm-review-tile">
                  <span>
                    <i className="adm-swatch pending" /> Pending
                  </span>
                  <strong>{pending}</strong>
                </div>
                <div className="adm-review-tile">
                  <span>
                    <i className="adm-swatch rejected" /> Rejected
                  </span>
                  <strong>{rejected}</strong>
                </div>
              </div>
            </div>
          </section>

          <section className="adm-card">
            <div className="adm-card-head">
              <div className="adm-card-title-wrap">
                <span className="adm-kpi-icon mint">
                  <FileText size={17} />
                </span>
                <div>
                  <h2>Recent admin activity</h2>
                  <p>{filteredAudit.length} events · newest first</p>
                </div>
              </div>
            </div>

            <div className="adm-activity-filters">
              <div className="adm-activity-search">
                <Search size={13} />
                <input
                  type="search"
                  placeholder="Filter..."
                  aria-label="Filter admin activity"
                  value={activitySearch}
                  onChange={(e) => setActivitySearch(e.target.value)}
                />
              </div>
              <div className="adm-cat-pills" role="group" aria-label="Filter activity category">
                {(["All", "Accounts", "Records", "Config"] as ActivityCategory[]).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    className={`adm-cat-pill ${activityCategory === cat ? "active" : ""}`}
                    onClick={() => setActivityCategory(cat)}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>

            <div className="adm-timeline">
              {groupedAudit.length === 0 ? (
                <div style={{ padding: "24px 8px", textAlign: "center", fontSize: 12.5, color: "var(--nx-ink-muted)" }}>
                  No administrator activity matches this filter.
                </div>
              ) : (
                groupedAudit.map((group) => {
                  const feedEntries: Array<
                    AnimatedListEntry & {
                      dt: Date;
                      info: ReturnType<typeof formatAuditEvent>;
                    }
                  > = group.items.map(({ event, dt, info }) => ({
                    id: event.id,
                    title: info.title,
                    description: `${info.actor} · ${info.target}`,
                    dt,
                    info,
                  }));

                  return (
                    <div key={group.dayKey}>
                      <div className="adm-day-group-label">{group.label}</div>
                      <AnimatedList
                        items={feedEntries}
                        className="adm-event-list !p-0"
                        gap={4}
                        maxHeight={320}
                        renderItem={(entry) => {
                          const typed = entry as AnimatedListEntry & {
                            dt: Date;
                            info: ReturnType<typeof formatAuditEvent>;
                          };
                          const { dt, info } = typed;
                          return (
                            <div className="adm-event-row">
                              <span
                                className={`adm-event-icon ${
                                  info.category === "Accounts"
                                    ? "accounts"
                                    : info.category === "Config"
                                      ? "config"
                                      : ""
                                }`}
                              >
                                {info.category === "Accounts" ? (
                                  <Users size={14} />
                                ) : info.category === "Config" ? (
                                  <Settings size={14} />
                                ) : (
                                  <FileText size={14} />
                                )}
                              </span>
                              <div className="adm-event-body">
                                <b>{info.title}</b>
                                <small>
                                  {info.actor} · {info.target}
                                </small>
                              </div>
                              <span className="adm-event-time">{formatEventTime(dt)}</span>
                            </div>
                          );
                        }}
                      />
                    </div>
                  );
                })
              )}
            </div>
          </section>
        </div>
      </div>

      {resetModalOpen && (
        <div
          className="modal-back"
          onClick={(e) => {
            if (e.target === e.currentTarget && !resetting) setResetModalOpen(false);
          }}
        >
          <div className="modal" role="dialog" aria-modal="true" aria-labelledby="reset-demo-title">
            <button
              type="button"
              className="close"
              aria-label="Close"
              disabled={resetting}
              onClick={() => setResetModalOpen(false)}
            >
              <X />
            </button>
            <div className="card-icon" style={{ margin: "0 auto 12px", width: 48, height: 48 }}>
              <RotateCcw size={22} />
            </div>
            <h2 id="reset-demo-title">Reset demo settings?</h2>
            <p>
              This restores the default AI guidance flags, SOS countdown (5 sec), clears the
              maintenance banner, and ensures demo care-team assignments are linked.
            </p>
            <div className="modal-actions">
              <button
                type="button"
                className="adm-btn outline"
                disabled={resetting}
                onClick={() => setResetModalOpen(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="adm-btn primary"
                disabled={resetting}
                onClick={handleResetDemo}
              >
                {resetting ? "Resetting..." : "Restore defaults"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
