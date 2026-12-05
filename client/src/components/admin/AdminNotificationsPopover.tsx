import { useEffect, useRef } from "react";
import {
  formatAuditEvent,
  formatRelativeTime,
  getInitials,
  type AuditEventItem,
} from "./adminActivityUtils";

export function AdminNotificationsPopover({
  open,
  onClose,
  notifications,
  unreadCount,
}: {
  open: boolean;
  onClose: () => void;
  notifications: AuditEventItem[];
  unreadCount: number;
}) {
  const ref = useRef<HTMLDivElement>(null);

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

  if (!open) return null;

  return (
    <div
      ref={ref}
      className="adm-notif-popover"
      role="dialog"
      aria-label="Admin notifications"
    >
      <div className="adm-notif-head">
        <h3>Notifications</h3>
        <span className={`adm-notif-badge ${unreadCount === 0 ? "clear" : ""}`}>
          {unreadCount > 0 ? `${unreadCount} new` : "All caught up"}
        </span>
      </div>
      <div className="adm-notif-list">
        {notifications.length === 0 ? (
          <div className="adm-notif-empty">No recent activity yet.</div>
        ) : (
          notifications.map((item, idx) => {
            const info = formatAuditEvent(item);
            const isUnread = idx < unreadCount;
            return (
              <div
                key={item.id}
                className={`adm-notif-item ${isUnread ? "unread" : ""}`}
              >
                <div className="adm-notif-avatar" aria-hidden="true">
                  {getInitials(info.actor)}
                </div>
                <div className="adm-notif-body">
                  <div className="adm-notif-title">
                    <b>{info.actor}</b> {info.verb}
                  </div>
                  <div className="adm-notif-meta">
                    {info.target} · {formatRelativeTime(item.created_at)}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
