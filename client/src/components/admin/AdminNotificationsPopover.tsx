import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, CheckCheck, MessageSquare, ShieldAlert } from "lucide-react";
import {
  formatAuditEvent,
  formatRelativeTime,
  getInitials,
  type AuditEventItem,
} from "./adminActivityUtils";
import { AnimatedList, GlassSurface, type AnimatedListEntry } from "@/components/motion";

type AdminNotifTab = "all" | "ai" | "activity";

function resolveAdminTarget(item: AuditEventItem): { url: string; category: "ai" | "activity"; label: string } {
  const action = String(item.action || "").toLowerCase();
  const entity = String(item.entity_type || "").toLowerCase();
  if (
    action.includes("ai_") ||
    action.includes("answer") ||
    action.includes("review") ||
    action.includes("config") ||
    entity === "answer" ||
    entity === "config"
  ) {
    return { url: "/admin/config", category: "ai", label: "System & AI" };
  }
  if (
    action.includes("user") ||
    action.includes("doctor") ||
    action.includes("patient") ||
    action.includes("deletion") ||
    entity === "user"
  ) {
    return { url: "/admin/users", category: "activity", label: "Users" };
  }
  return { url: "/admin/dashboard", category: "activity", label: "Overview" };
}

export function AdminNotificationsPopover({
  open,
  onClose,
  notifications,
  unreadCount,
  onNavigate,
  onMarkAllRead,
}: {
  open: boolean;
  onClose: () => void;
  notifications: AuditEventItem[];
  unreadCount: number;
  onNavigate?: (url: string) => void;
  onMarkAllRead?: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [tab, setTab] = useState<AdminNotifTab>("all");

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('button[aria-label="Notifications"]')) return;
      if (ref.current && !ref.current.contains(target)) {
        onClose();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, onClose]);

  const filtered = useMemo(() => {
    if (tab === "all") return notifications;
    return notifications.filter((item) => {
      const target = resolveAdminTarget(item);
      return tab === "ai" ? target.category === "ai" : target.category === "activity";
    });
  }, [notifications, tab]);

  if (!open) return null;

  const listItems: Array<AnimatedListEntry & { raw: AuditEventItem; origIdx: number }> = filtered.map(
    (item, idx) => {
      const info = formatAuditEvent(item);
      return {
        id: item.id ?? idx,
        title: `${info.actor} ${info.verb}`,
        description: info.target,
        raw: item,
        origIdx: idx,
      };
    },
  );

  return (
    <div
      ref={ref}
      className="adm-notif-popover"
      role="dialog"
      aria-label="Admin notifications"
    >
      <GlassSurface blur={12} backgroundOpacity={0.94} borderRadius={16}>
        <div>
          <div className="adm-notif-head">
            <h3>Notifications</h3>
            <div className="nx-notif-head-right">
              {unreadCount > 0 && onMarkAllRead && (
                <button
                  type="button"
                  className="nx-notif-mark-read"
                  onClick={onMarkAllRead}
                  title="Mark all as read"
                >
                  <CheckCheck size={14} aria-hidden="true" />
                  <span>Mark read</span>
                </button>
              )}
              <span className={`adm-notif-badge ${unreadCount === 0 ? "clear" : ""}`}>
                {unreadCount > 0 ? `${unreadCount} new` : "All caught up"}
              </span>
            </div>
          </div>

          <div className="nx-notif-tabs" role="tablist" aria-label="Filter notifications">
            {[
              { id: "all", label: "All" },
              { id: "ai", label: "AI & Config" },
              { id: "activity", label: "Users & Audit" },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={tab === t.id}
                className={`nx-notif-tab ${tab === t.id ? "active" : ""}`}
                onClick={() => setTab(t.id as AdminNotifTab)}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="adm-notif-list">
            {filtered.length === 0 ? (
              <div className="adm-notif-empty">No recent activity in this view.</div>
            ) : (
              <AnimatedList
                items={listItems}
                maxHeight={300}
                gap={4}
                className="!p-0"
                renderItem={(entry, idx) => {
                  const typed = entry as AnimatedListEntry & { raw: AuditEventItem };
                  const item = typed.raw;
                  const info = formatAuditEvent(item);
                  const target = resolveAdminTarget(item);
                  const isUnread = idx < unreadCount;
                  return (
                    <button
                      type="button"
                      className={`adm-notif-item nx-notif-action w-full ${isUnread ? "unread" : ""}`}
                      onClick={() => {
                        onClose();
                        onNavigate?.(target.url);
                      }}
                    >
                      <div className="adm-notif-avatar" aria-hidden="true">
                        {getInitials(info.actor)}
                      </div>
                      <div className="adm-notif-body">
                        <div className="adm-notif-title">
                          <b>{info.actor}</b> {info.verb}
                        </div>
                        <div className="adm-notif-meta">
                          {info.target} · {formatRelativeTime(item.created_at)} · {target.label}
                        </div>
                      </div>
                      <ArrowRight size={14} className="nx-notif-arrow" aria-hidden="true" />
                    </button>
                  );
                }}
              />
            )}
          </div>

          <div className="nx-notif-foot">
            <button
              type="button"
              className="nx-notif-foot-btn"
              onClick={() => {
                onClose();
                onNavigate?.("/admin/config");
              }}
            >
              <MessageSquare size={14} aria-hidden="true" />
              <span>AI reviews &amp; alerts</span>
            </button>
            <button
              type="button"
              className="nx-notif-foot-btn"
              onClick={() => {
                onClose();
                onNavigate?.("/admin/users");
              }}
            >
              <ShieldAlert size={14} aria-hidden="true" />
              <span>Manage users</span>
            </button>
          </div>
        </div>
      </GlassSurface>
    </div>
  );
}
