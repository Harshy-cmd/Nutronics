import { useEffect, useRef } from "react";
import { Sparkles, X } from "lucide-react";

export function RegeneratePlanModal({
  open,
  busy,
  error,
  onConfirm,
  onClose,
}: {
  open: boolean;
  busy: boolean;
  error: string | null;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const prevFocus = document.activeElement as HTMLElement | null;
    const node = dialogRef.current;
    const firstFocusable = node?.querySelector<HTMLElement>("button:not([disabled])");
    firstFocusable?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key === "Tab" && node) {
        const focusables = Array.from(
          node.querySelectorAll<HTMLElement>('button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])')
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      prevFocus?.focus?.();
    };
  }, [open, busy, onClose]);

  if (!open) return null;

  return (
    <div
      className="modal-back"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div
        ref={dialogRef}
        className="modal diet-regen-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="regen-plan-title"
        aria-describedby="regen-plan-desc"
      >
        <button
          type="button"
          className="close"
          onClick={onClose}
          aria-label="Close regenerate dialog"
          disabled={busy}
        >
          <X size={20} aria-hidden="true" />
        </button>
        <div className="diet-regen-icon" aria-hidden="true">
          <Sparkles size={22} />
        </div>
        <div className="eyebrow">AI DRAFT PLAN</div>
        <h2 id="regen-plan-title">Regenerate your 7-day plan?</h2>
        <p id="regen-plan-desc">
          Nutronics will build a fresh 7-day multi-dish draft from verified IFCT foods tailored to your recorded
          conditions, allergies, and medications. It will be saved as awaiting clinician review.
        </p>
        {error && (
          <div className="auth-error" role="alert" style={{ textAlign: "left", marginBottom: 14 }}>
            <span>{error}</span>
          </div>
        )}
        <div className="modal-actions">
          <button type="button" className="button subtle" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="button" className="button primary" onClick={onConfirm} disabled={busy}>
            {busy ? "Generating plan…" : "Regenerate plan"}
          </button>
        </div>
      </div>
    </div>
  );
}
