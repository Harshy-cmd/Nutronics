import React, { useEffect, useState } from "react";
import QRCode from "qrcode";
import {
  X,
  Share2,
  Copy,
  Check,
  ShieldCheck,
  Trash2,
  Clock,
  Eye,
  QrCode,
  Loader2,
  ExternalLink,
} from "lucide-react";
import { api } from "../../api";
import { formatRecordDate, type HealthRecordItem } from "./types";

const API_BASE =
  import.meta.env.VITE_API_URL?.trim() ||
  (import.meta.env.DEV ? "http://localhost:4000/api" : "/api");

function getApiOrigin(): string {
  if (API_BASE.startsWith("http")) {
    try {
      return new URL(API_BASE).origin;
    } catch {
      return window.location.origin;
    }
  }
  return window.location.origin;
}

export interface ShareLogItem {
  id: number;
  accessedAt: string;
  action: string;
  ipAddress: string | null;
  userAgent: string | null;
}

export interface ShareRecordEntry {
  id: string;
  recordId: number;
  recipientLabel: string;
  expiresAt: string;
  revokedAt: string | null;
  createdAt: string;
  isActive: boolean;
  accessCount: number;
  lastAccessedAt: string | null;
  logs: ShareLogItem[];
}

export function ShareRecordModal({
  record,
  isOpen,
  onClose,
  onSharesChanged,
  notify,
}: {
  record: HealthRecordItem | null;
  isOpen: boolean;
  onClose: () => void;
  onSharesChanged: () => void;
  notify: (msg: string) => void;
}) {
  const [recipientLabel, setRecipientLabel] = useState("");
  const [expiresInDays, setExpiresInDays] = useState(7);
  const [creating, setCreating] = useState(false);
  const [latestLink, setLatestLink] = useState<string | null>(null);
  const [latestQrUrl, setLatestQrUrl] = useState<string | null>(null);
  const [showQr, setShowQr] = useState(false);
  const [copied, setCopied] = useState(false);

  const [shares, setShares] = useState<ShareRecordEntry[]>([]);
  const [loadingShares, setLoadingShares] = useState(false);
  const [sharesError, setSharesError] = useState<string | null>(null);
  const [revokingId, setRevokingId] = useState<string | null>(null);

  const loadShares = async (recordId: number) => {
    setLoadingShares(true);
    setSharesError(null);
    try {
      const res = await api<{ shares: ShareRecordEntry[] }>(
        `/patient/health-records/${recordId}/shares`
      );
      setShares(res.shares || []);
    } catch (err: any) {
      setSharesError(err?.message || "Could not load active shares.");
    } finally {
      setLoadingShares(false);
    }
  };

  useEffect(() => {
    if (!isOpen || !record) return;
    setRecipientLabel(record.doctorName || "Dr. / Care Team");
    setExpiresInDays(7);
    setLatestLink(null);
    setLatestQrUrl(null);
    setShowQr(false);
    setCopied(false);
    void loadShares(record.id);
  }, [isOpen, record?.id]);

  useEffect(() => {
    if (!showQr || !latestLink) return;
    let cancelled = false;
    QRCode.toDataURL(latestLink, {
      width: 180,
      margin: 2,
      color: { dark: "var(--nx-accent)", light: "#FFFFFF" },
    })
      .then((url) => {
        if (!cancelled) setLatestQrUrl(url);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [showQr, latestLink]);

  if (!isOpen || !record) return null;

  const handleCreateShare = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      const res = await api<{ share: ShareRecordEntry; shareUrl: string }>(
        `/patient/health-records/${record.id}/shares`,
        {
          method: "POST",
          body: JSON.stringify({
            recipientLabel: recipientLabel.trim() || "Doctor",
            expiresInDays,
          }),
        }
      );
      const fullUrl = res.shareUrl.startsWith("http")
        ? res.shareUrl
        : `${getApiOrigin()}${res.shareUrl}`;
      setLatestLink(fullUrl);
      setCopied(false);
      await loadShares(record.id);
      onSharesChanged();
      notify(`Share link created (${expiresInDays}-day expiry)`);
    } catch (err: any) {
      notify(err?.message || "Failed to create share link");
    } finally {
      setCreating(false);
    }
  };

  const handleRevoke = async (shareId: string) => {
    setRevokingId(shareId);
    try {
      await api(`/patient/health-records/${record.id}/shares/${shareId}`, {
        method: "DELETE",
      });
      await loadShares(record.id);
      onSharesChanged();
      notify("Share link revoked");
    } catch (err: any) {
      notify(err?.message || "Could not revoke link");
    } finally {
      setRevokingId(null);
    }
  };

  const activeShares = shares.filter((s) => s.isActive);

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label={`Share ${record.title}`}
      data-testid="share-record-modal"
    >
      <div className="bg-white border border-slate-200 rounded-2xl shadow-xl w-full max-w-xl overflow-hidden my-auto">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-[var(--nx-ink)] m-0 flex items-center gap-2">
              <Share2 size={16} className="text-[var(--nx-accent)]" aria-hidden="true" />
              Share with doctor
            </h2>
            <p className="text-xs text-slate-500 m-0 mt-0.5 truncate max-w-md">
              {record.title} · {formatRecordDate(record.recordDate)}
            </p>
          </div>
          <button
            type="button"
            aria-label="Close share dialog"
            onClick={onClose}
            className="min-w-[44px] min-h-[44px] rounded-xl text-slate-500 hover:bg-slate-100 flex items-center justify-center"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <div className="p-5 space-y-5 max-h-[80vh] overflow-y-auto">
          {/* Create Expiring Link Form */}
          <form onSubmit={handleCreateShare} className="space-y-3 bg-[var(--nx-surface-subtle)] border border-slate-200 rounded-xl p-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block text-xs font-semibold text-slate-700">
                Who are you sharing with?
                <input
                  type="text"
                  value={recipientLabel}
                  onChange={(e) => setRecipientLabel(e.target.value)}
                  placeholder="e.g. Dr. A. Rao"
                  required
                  className="mt-1 w-full min-h-[42px] px-3 rounded-xl border border-slate-200 bg-white text-xs text-slate-800"
                  data-testid="share-recipient-input"
                />
              </label>
              <label className="block text-xs font-semibold text-slate-700">
                Link expires after
                <select
                  value={expiresInDays}
                  onChange={(e) => setExpiresInDays(Number(e.target.value))}
                  className="mt-1 w-full min-h-[42px] px-3 rounded-xl border border-slate-200 bg-white text-xs text-slate-800"
                  data-testid="share-expiry-select"
                >
                  <option value={1}>24 hours (1 day)</option>
                  <option value={7}>7 days (default)</option>
                  <option value={14}>14 days</option>
                  <option value={30}>30 days</option>
                </select>
              </label>
            </div>

            <button
              type="submit"
              disabled={creating}
              className="w-full min-h-[44px] rounded-xl bg-[var(--nx-accent)] hover:bg-[var(--nx-accent-hover)] text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50"
              data-testid="create-share-link-button"
            >
              {creating ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <Share2 size={15} aria-hidden="true" />}
              Create expiring share link
            </button>
          </form>

          {/* Newly Generated Link + Copy + QR */}
          {latestLink && (
            <div
              className="bg-[var(--nx-accent-soft)] border border-[var(--nx-accent-border)] rounded-xl p-3.5 space-y-2.5"
              data-testid="generated-share-link-box"
            >
              <div className="text-xs font-bold text-[var(--nx-accent)]">
                Share link ready — expires in {expiresInDays} {expiresInDays === 1 ? "day" : "days"}
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={latestLink}
                  aria-label="Generated share link"
                  className="flex-1 px-2.5 py-2 rounded-lg border border-[var(--nx-accent-border)] bg-white text-xs text-slate-800"
                />
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await navigator.clipboard?.writeText(latestLink);
                      setCopied(true);
                      notify("Link copied to clipboard");
                    } catch {
                      notify("Copy manually from the box");
                    }
                  }}
                  className="min-h-[44px] px-3.5 rounded-lg bg-[var(--nx-accent)] text-white text-xs font-semibold inline-flex items-center gap-1 shrink-0"
                  data-testid="copy-share-link-button"
                >
                  {copied ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
                  {copied ? "Copied" : "Copy"}
                </button>
              </div>
              <div className="flex items-center gap-3 text-xs">
                <button
                  type="button"
                  onClick={() => setShowQr((v) => !v)}
                  className="text-[var(--nx-accent)] font-semibold inline-flex items-center gap-1 hover:underline"
                >
                  <QrCode size={13} aria-hidden="true" />
                  {showQr ? "Hide QR code" : "Show QR code for clinic visit"}
                </button>
                <a
                  href={latestLink}
                  target="_blank"
                  rel="noreferrer"
                  className="text-[var(--nx-accent)] font-semibold inline-flex items-center gap-1 hover:underline"
                >
                  <ExternalLink size={13} aria-hidden="true" />
                  Open preview
                </a>
              </div>
              {showQr && latestQrUrl && (
                <div className="pt-1 flex justify-center">
                  <img
                    src={latestQrUrl}
                    alt="QR code for shared record link"
                    className="w-40 h-40 rounded-lg border border-slate-200 bg-white p-1"
                  />
                </div>
              )}
            </div>
          )}

          {/* Who Has Access & Access Log */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 m-0">
                Who has access ({activeShares.length} active)
              </h3>
            </div>

            {loadingShares && (
              <div className="text-xs text-slate-500 flex items-center gap-2 py-2">
                <Loader2 size={14} className="animate-spin" aria-hidden="true" />
                Loading share history…
              </div>
            )}

            {sharesError && (
              <p className="text-xs text-red-700 m-0" role="alert">
                {sharesError}
              </p>
            )}

            {!loadingShares && !sharesError && shares.length === 0 && (
              <p className="text-xs text-slate-500 m-0 py-2" data-testid="no-shares-text">
                Not shared with anyone yet. Only you can view this document.
              </p>
            )}

            {!loadingShares && shares.length > 0 && (
              <ul className="space-y-2.5 m-0 p-0 list-none" data-testid="shares-access-list">
                {shares.map((s) => {
                  const statusLabel = s.revokedAt
                    ? "Revoked"
                    : s.isActive
                      ? "Active"
                      : "Expired";
                  const statusClass = s.revokedAt
                    ? "bg-red-50 text-red-700 border-red-200"
                    : s.isActive
                      ? "bg-[var(--nx-accent-soft)] text-[var(--nx-accent)] border-[var(--nx-accent-border)]"
                      : "bg-slate-100 text-slate-600 border-slate-200";

                  return (
                    <li
                      key={s.id}
                      className="border border-slate-200 rounded-xl p-3 space-y-2 bg-white text-xs"
                      data-testid={`share-entry-${s.id}`}
                    >
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-2">
                          <strong className="text-slate-800">{s.recipientLabel}</strong>
                          <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${statusClass}`}>
                            {statusLabel}
                          </span>
                        </div>
                        {s.isActive && (
                          <button
                            type="button"
                            disabled={revokingId === s.id}
                            onClick={() => void handleRevoke(s.id)}
                            className="min-h-[44px] px-3 rounded-lg border border-red-200 text-red-700 hover:bg-red-50 text-xs font-semibold inline-flex items-center gap-1"
                            data-testid={`revoke-share-${s.id}`}
                          >
                            <Trash2 size={12} aria-hidden="true" />
                            {revokingId === s.id ? "Revoking…" : "Revoke"}
                          </button>
                        )}
                      </div>

                      <div className="flex items-center gap-3 text-[11px] text-slate-500 flex-wrap">
                        <span className="inline-flex items-center gap-1">
                          <Clock size={11} aria-hidden="true" />
                          Expires {formatRecordDate(s.expiresAt)}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Eye size={11} aria-hidden="true" />
                          {s.accessCount} {s.accessCount === 1 ? "access" : "accesses"}
                        </span>
                      </div>

                      {s.logs.length > 0 && (
                        <div className="bg-slate-50 rounded-lg p-2 space-y-1 text-[11px] text-slate-600">
                          <div className="font-semibold text-slate-700">Recent access log</div>
                          {s.logs.slice(0, 3).map((log) => (
                            <div key={log.id} className="flex items-center justify-between gap-2">
                              <span className="capitalize">{log.action}</span>
                              <span>
                                {new Date(log.accessedAt).toLocaleString("en-IN", {
                                  dateStyle: "medium",
                                  timeStyle: "short",
                                })}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="flex items-start gap-2 text-[11px] text-slate-500 bg-slate-50 border border-slate-200 rounded-xl p-3">
            <ShieldCheck size={15} className="text-[var(--nx-accent)] shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              Share links only grant read-only access to this single document and automatically expire. You can revoke any link at any time.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
