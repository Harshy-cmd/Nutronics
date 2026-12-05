import { useEffect, useRef } from "react";
import { Sparkles, X, ShieldAlert, RefreshCw, Check } from "lucide-react";
import type { ConsentResponse } from "../types";
import {
  getAssistantStrings,
  resolveLanguage,
  type SupportedLanguage,
} from "../i18n/assistantStrings";

export interface ConsentModalProps {
  isOpen: boolean;
  consentData: ConsentResponse | null;
  onAgree: () => Promise<void> | void;
  onDecline: () => void;
  loading: boolean;
  saving: boolean;
  error: string | null;
  onRetry: () => void;
  lang?: string;
}

export function ConsentModal({
  isOpen,
  consentData,
  onAgree,
  onDecline,
  loading,
  saving,
  error,
  onRetry,
  lang,
}: ConsentModalProps) {
  const modalRef = useRef<HTMLDivElement>(null);
  const agreeBtnRef = useRef<HTMLButtonElement>(null);
  const retryBtnRef = useRef<HTMLButtonElement>(null);
  const strings = getAssistantStrings(lang);
  const resolvedLang: SupportedLanguage = resolveLanguage(lang);

  // Dynamic consent text from server payload or default fallback, strictly plain text
  const consentText =
    consentData?.text?.[resolvedLang] ||
    consentData?.text?.en ||
    strings.defaultConsentText;

  // Accessibility: Focus Trap and Escape key handling
  useEffect(() => {
    if (!isOpen) return;

    // Set initial focus
    const timer = setTimeout(() => {
      if (error && retryBtnRef.current) {
        retryBtnRef.current.focus();
      } else if (agreeBtnRef.current) {
        agreeBtnRef.current.focus();
      }
    }, 50);

    const handleKeyDown = (e: KeyboardEvent) => {
      // Escape key must NEVER silently grant consent; it acts as explicit decline
      if (e.key === "Escape") {
        e.preventDefault();
        onDecline();
        return;
      }

      if (e.key === "Tab" && modalRef.current) {
        const focusableElements = modalRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        );

        if (focusableElements.length === 0) return;

        const firstElement = focusableElements[0];
        const lastElement = focusableElements[focusableElements.length - 1];

        if (e.shiftKey) {
          if (document.activeElement === firstElement) {
            e.preventDefault();
            lastElement.focus();
          }
        } else {
          if (document.activeElement === lastElement) {
            e.preventDefault();
            firstElement.focus();
          }
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, error, onDecline]);

  if (!isOpen) return null;

  return (
    <div
      className="modal-back fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm"
      role="presentation"
      onClick={(e) => {
        // Clicking backdrop closes modal without granting
        if (e.target === e.currentTarget) {
          onDecline();
        }
      }}
    >
      <div
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="consent-modal-title"
        aria-describedby="consent-modal-desc"
        className="modal relative w-full max-w-lg bg-white rounded-2xl shadow-2xl border border-line p-6 md:p-8"
      >
        <button
          type="button"
          onClick={onDecline}
          aria-label={strings.closeButtonAriaLabel}
          className="close absolute top-5 right-5 text-muted hover:text-ink transition-colors p-1 rounded-lg focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:outline-none"
        >
          <X size={20} aria-hidden="true" />
        </button>

        <div className="flex items-center gap-3 mb-3 pr-8">
          <div className="w-10 h-10 rounded-xl bg-mint flex items-center justify-center text-teal">
            <Sparkles size={20} aria-hidden="true" />
          </div>
          <div>
            <div className="eyebrow text-xs font-bold text-teal tracking-wider uppercase">
              {strings.modalSubtitle}
            </div>
            <h2
              id="consent-modal-title"
              className="text-lg md:text-xl font-bold text-ink"
            >
              {strings.modalTitle}
            </h2>
          </div>
        </div>

        {error ? (
          <div
            className="my-4 p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-900"
            role="alert"
          >
            <div className="flex items-start gap-3">
              <ShieldAlert className="text-amber-600 shrink-0 mt-0.5" size={20} aria-hidden="true" />
              <div>
                <p className="text-sm font-semibold mb-1">
                  {strings.errorLoadingConsent}
                </p>
                <p className="text-xs text-amber-800 mb-3">{error}</p>
                <button
                  ref={retryBtnRef}
                  type="button"
                  onClick={onRetry}
                  disabled={loading}
                  className="button subtle flex items-center gap-1.5 text-xs py-1.5 px-3 rounded-lg border border-amber-300 bg-white hover:bg-amber-100 focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:outline-none"
                >
                  <RefreshCw size={14} className={loading ? "animate-spin" : ""} aria-hidden="true" />
                  <span>{strings.retryButton}</span>
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="my-4 p-4 rounded-xl bg-slate-50 border border-line">
            <p
              id="consent-modal-desc"
              className="text-sm text-ink leading-relaxed"
            >
              {consentText}
            </p>
          </div>
        )}

        <div className="modal-actions flex items-center justify-end gap-3 mt-6 pt-4 border-t border-line">
          <button
            type="button"
            disabled={saving}
            onClick={onDecline}
            className="button subtle py-2 px-4 rounded-xl text-sm font-semibold text-muted hover:text-ink hover:bg-slate-100 transition-colors focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:outline-none"
          >
            {strings.declineButton}
          </button>
          <button
            ref={agreeBtnRef}
            type="button"
            disabled={saving || loading || Boolean(error)}
            onClick={() => onAgree()}
            className="button primary flex items-center gap-2 py-2 px-5 rounded-xl text-sm font-bold bg-teal text-white hover:bg-deep transition-all shadow-md hover:shadow-lg disabled:opacity-50 disabled:cursor-not-allowed focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:outline-none"
          >
            {saving ? (
              <RefreshCw size={16} className="animate-spin" aria-hidden="true" />
            ) : (
              <Check size={16} aria-hidden="true" />
            )}
            <span>{saving ? strings.agreeingButton : strings.agreeButton}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
