import React, { useEffect, useRef, useState } from "react";
import { Sparkles, MessageCircle, ArrowRight, ShieldCheck, Info, Loader2 } from "lucide-react";
import { api } from "../api";
import { Card } from "../components/Card";
import { TrustBadge } from "../components/TrustBadge";
import { TagPill } from "../components/TagPill";
import { CareTeamNotice } from "../components/CareTeamNotice";
import { EmergencyCard } from "../components/EmergencyCard";
import { ConsentModal } from "../components/ConsentModal";
import { useConsent } from "../hooks/useConsent";
import { getAssistantStrings } from "../i18n/assistantStrings";
import { DISCLAIMER } from "../constants";
import {
  parseTrustLabel,
  type AssistantAskResponse,
  type AssistantHistoryMessage,
  type ReviewState,
  type TrustLabel,
} from "../types";

export interface ChatMessage {
  id: string;
  question: string;
  answer: string | null;
  trustLabel: TrustLabel | null;
  tags: string[];
  replyKind: string | null;
  offlineGuidance: boolean;
  reviewState?: ReviewState;
  requiresDoctorReview?: boolean;
  isPending?: boolean;
  isError?: boolean;
}

export function Assistant({
  data,
  refresh,
}: {
  data?: any;
  refresh?: () => void;
}) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [question, setQuestion] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [confirmWithdraw, setConfirmWithdraw] = useState(false);
  const [announcement, setAnnouncement] = useState("");

  const inputRef = useRef<HTMLTextAreaElement>(null);
  const userLang = data?.user?.settings?.language;
  const strings = getAssistantStrings(userLang);
  const consent = useConsent();

  // Load chat history on mount
  useEffect(() => {
    let isMounted = true;
    async function loadHistory() {
      try {
        const res = await api<{ messages: AssistantHistoryMessage[] }>(
          "/patient/assistant/history"
        );
        if (isMounted && res?.messages && Array.isArray(res.messages)) {
          const loaded: ChatMessage[] = res.messages.map((m) => {
            const isOffline = Boolean(m.offlineGuidance);
            return {
              id: m.id,
              question: m.question,
              answer: m.answer,
              // Invariant: never compute, default or upgrade trust label client-side; offline replies always have null label
              trustLabel: isOffline ? null : parseTrustLabel(m.trustLabel),
              tags: Array.isArray(m.tags) ? m.tags : [],
              replyKind: m.replyKind || null,
              offlineGuidance: isOffline,
              reviewState: m.reviewState || "NONE",
              requiresDoctorReview: Boolean(m.requiresDoctorReview),
            };
          });
          setMessages(loaded);
        }
      } catch {
        // Fallback silently if history unavailable; user can still ask questions
      }
    }
    loadHistory();
    return () => {
      isMounted = false;
    };
  }, []);

  const handleSend = async (customQ?: string) => {
    const raw = customQ ?? question;
    const q = raw.trim();
    if (!q || submitting || consent.isBlocked) return;
    if (q.length > 2000) return;

    setSubmitting(true);
    const tempId = "pending-" + Date.now();

    // Optimistic user bubble + pending assistant state
    const optimisticMessage: ChatMessage = {
      id: tempId,
      question: q,
      answer: null,
      trustLabel: null,
      tags: [],
      replyKind: null,
      offlineGuidance: false,
      isPending: true,
    };

    setMessages((prev) => [...prev, optimisticMessage]);
    setQuestion("");
    setAnnouncement(`Question sent: ${q}`);

    try {
      const res: AssistantAskResponse = await api("/patient/assistant/ask", {
        method: "POST",
        body: JSON.stringify({
          message: q,
          conversationId: conversationId || undefined,
        }),
      });

      if (res.conversationId) {
        setConversationId(res.conversationId);
      }

      const replyText = res.reply || res.answer || "";
      const isOffline = Boolean(res.offlineGuidance);
      const safeTrustLabel = isOffline ? null : parseTrustLabel(res.trustLabel);

      setMessages((prev) =>
        prev.map((item) =>
          item.id === tempId
            ? {
                id: "msg-" + Date.now(),
                question: q,
                answer: replyText,
                trustLabel: safeTrustLabel,
                tags: Array.isArray(res.tags) ? res.tags : [],
                replyKind: res.replyKind || null,
                offlineGuidance: isOffline,
                requiresDoctorReview: Boolean(res.requiresDoctorReview),
                isPending: false,
              }
            : item
        )
      );

      setAnnouncement(`Assistant answered: ${replyText.slice(0, 100)}`);
      if (refresh) refresh();
    } catch (err: any) {
      const is429 = err?.status === 429 || String(err?.message || "").includes("429");
      const errorMessage = is429 ? strings.rateLimitError : strings.genericError;

      setMessages((prev) =>
        prev.map((item) =>
          item.id === tempId
            ? {
                id: "err-" + Date.now(),
                question: q,
                answer: errorMessage,
                trustLabel: null,
                tags: ["Offline guidance"],
                replyKind: null,
                offlineGuidance: true,
                isPending: false,
                isError: true,
              }
            : item
        )
      );
      setAnnouncement(`Notice: ${errorMessage}`);
    } finally {
      setSubmitting(false);
      setTimeout(() => {
        inputRef.current?.focus();
      }, 50);
    }
  };

  const remainingChars = 2000 - question.length;

  return (
    <>
      {/* Step 3 Consent Modal */}
      <ConsentModal
        isOpen={consent.isModalOpen}
        consentData={consent.consentData}
        onAgree={async () => {
          await consent.grantConsent();
        }}
        onDecline={consent.declineConsent}
        loading={consent.loading}
        saving={consent.saving}
        error={consent.error}
        onRetry={consent.retry}
        lang={userLang}
      />

      {/* Screen-reader announcement polite live region */}
      <div
        aria-live="polite"
        aria-atomic="true"
        className="sr-only"
        data-testid="assistant-live-region"
      >
        {announcement}
      </div>

      {/* Intro Header */}
      <div className="assistant-intro">
        <span className="ai-avatar">
          <Sparkles aria-hidden="true" />
        </span>
        <div>
          <b>A little clarity, whenever you need it.</b>
          <p>
            Ask about a food, a meal swap, or medicine timing. New guidance may
            need your doctor's review.
          </p>
        </div>
      </div>

      {/* Persistent AI-Off Banner (when declined/revoked) */}
      {consent.showAiOffBanner && (
        <div
          className="ai-off-banner mb-4 p-4 rounded-xl bg-slate-100 border border-slate-300 text-slate-800 flex items-center justify-between gap-3 flex-wrap"
          role="status"
          data-testid="ai-off-banner"
        >
          <div className="flex items-center gap-2.5">
            <Info size={18} className="text-slate-600 shrink-0" aria-hidden="true" />
            <p className="text-xs sm:text-sm font-medium m-0">
              {strings.aiOffBannerText}
            </p>
          </div>
          <button
            type="button"
            onClick={consent.openModal}
            className="button primary text-xs py-1.5 px-3 rounded-lg bg-teal text-white hover:bg-deep font-semibold whitespace-nowrap focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:outline-none"
          >
            {strings.turnOnAiButton}
          </button>
        </div>
      )}

      {/* Consent Granted Status Strip with Revocation Option */}
      {consent.isGranted && (
        <div className="consent-status-strip mb-3 flex items-center justify-between text-xs text-muted flex-wrap gap-2">
          <span className="flex items-center gap-1.5 text-teal font-medium">
            <ShieldCheck size={15} aria-hidden="true" />
            <span>{strings.consentBadgeGranted}</span>
          </span>
          {!confirmWithdraw ? (
            <button
              type="button"
              onClick={() => setConfirmWithdraw(true)}
              className="text-xs text-muted hover:text-red-700 underline focus-visible:ring-2 focus-visible:ring-teal-600 rounded px-1"
            >
              {strings.withdrawConsentButton}
            </button>
          ) : (
            <div
              className="flex items-center gap-2 bg-amber-50 border border-amber-200 p-2 rounded-lg flex-wrap"
              role="alert"
            >
              <span className="text-amber-900 font-medium">
                {strings.withdrawConfirmPrompt}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={consent.saving}
                  onClick={async () => {
                    await consent.withdrawConsent();
                    setConfirmWithdraw(false);
                  }}
                  className="button primary text-xs py-1 px-2.5 bg-red-600 hover:bg-red-700 text-white rounded font-bold focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:outline-none"
                >
                  {consent.saving ? strings.withdrawingButton : strings.withdrawConfirmYes}
                </button>
                <button
                  type="button"
                  disabled={consent.saving}
                  onClick={() => setConfirmWithdraw(false)}
                  className="button subtle text-xs py-1 px-2.5 rounded font-medium focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:outline-none"
                >
                  {strings.withdrawConfirmCancel}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Main Chat Interface */}
      <Card
        title="Ask your nutrition assistant"
        subtitle="Personalized to your care profile"
        icon={MessageCircle}
      >
        <div
          className="chat-history space-y-4 max-h-[500px] overflow-y-auto pr-1"
          data-testid="chat-history"
        >
          {messages.map((m) => (
            <div className="chat-pair space-y-2" key={m.id} data-testid={`chat-turn-${m.id}`}>
              {/* Optimistic User Bubble */}
              <div
                className="bubble user-bubble self-end ml-auto bg-emerald-50 text-emerald-950 p-3 rounded-xl max-w-[85%] text-xs leading-relaxed"
                style={{ whiteSpace: "pre-wrap" }}
                data-testid="user-bubble"
              >
                {m.question}
              </div>

              {/* Pending Assistant Indicator */}
              {m.isPending && (
                <div
                  className="bubble assistant-bubble bg-slate-50 border border-slate-200 text-slate-600 p-3 rounded-xl max-w-[85%] text-xs flex items-center gap-2"
                  role="status"
                  data-testid="assistant-loading-indicator"
                >
                  <Loader2 size={15} className="animate-spin text-teal-700 shrink-0" aria-hidden="true" />
                  <span>{strings.assistantLoading}</span>
                </div>
              )}

              {/* Emergency Card Path */}
              {!m.isPending && m.answer && m.replyKind === "EMERGENCY" && (
                <div className="w-full">
                  <EmergencyCard reply={m.answer} lang={userLang} />
                </div>
              )}

              {/* Standard Assistant Reply Path */}
              {!m.isPending && m.answer && m.replyKind !== "EMERGENCY" && (
                <div
                  className="bubble assistant-bubble bg-slate-50 border border-slate-200 text-slate-800 p-3.5 rounded-xl max-w-[90%] text-xs leading-relaxed space-y-2.5"
                  data-testid="assistant-bubble"
                >
                  <div style={{ whiteSpace: "pre-wrap" }} data-testid="assistant-reply-text">
                    {m.answer}
                  </div>

                  {/* Trust Badge & Neutral Tags */}
                  {((!m.offlineGuidance && m.trustLabel) || (m.tags && m.tags.length > 0)) && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      {m.reviewState !== "REJECTED" && !m.offlineGuidance && m.trustLabel && (
                        <TrustBadge label={m.trustLabel} lang={userLang} />
                      )}
                      {m.tags.map((tag) => (
                        <TagPill key={tag} tag={tag} lang={userLang} />
                      ))}
                    </div>
                  )}

                  {/* Care Team Notice (governed by server fields & consent state) */}
                  <CareTeamNotice
                    trustLabel={m.trustLabel}
                    reviewState={m.reviewState}
                    requiresDoctorReview={m.requiresDoctorReview}
                    offlineGuidance={m.offlineGuidance}
                    aiConsentOff={!consent.isGranted}
                    lang={userLang}
                  />
                </div>
              )}
            </div>
          ))}
        </div>

        {/* Suggestion Chips */}
        <div className="suggestions flex flex-wrap gap-2 my-3">
          {[
            "Can I eat mango with diabetes?",
            "Low-sodium breakfast swap for idli",
            "When should I take Metformin?",
          ].map((suggestion) => (
            <button
              key={suggestion}
              type="button"
              disabled={submitting || consent.isBlocked}
              onClick={() => {
                if (!submitting && !consent.isBlocked) {
                  setQuestion(suggestion);
                  handleSend(suggestion);
                }
              }}
              className="text-xs px-3 py-1.5 rounded-full border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 transition-colors disabled:opacity-50"
            >
              {suggestion}
            </button>
          ))}
        </div>

        {/* Chat Input & Accessibility Controls */}
        <div className="chat-input-container border-t pt-3 mt-2">
          <div className="flex items-center justify-between text-[11px] text-slate-500 mb-1.5 px-1">
            <label htmlFor="assistant-question-input" className="font-medium text-slate-600">
              {strings.inputPlaceholder}
            </label>
            <span
              id="char-counter"
              className={remainingChars < 100 ? "text-amber-700 font-bold" : ""}
              aria-live="polite"
            >
              {question.length} / 2000 {strings.charCounterLabel}
            </span>
          </div>

          <div className="chat-input flex gap-2 items-end">
            <textarea
              ref={inputRef}
              id="assistant-question-input"
              rows={2}
              maxLength={2000}
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              disabled={submitting || consent.isBlocked}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  handleSend();
                }
              }}
              placeholder={
                consent.isBlocked
                  ? strings.chatBlockedPlaceholder
                  : strings.inputPlaceholder
              }
              aria-label={strings.inputPlaceholder}
              aria-describedby="char-counter"
              className="flex-1 p-2.5 rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-teal-600 text-xs sm:text-sm leading-relaxed resize-none disabled:bg-slate-100 disabled:text-slate-400"
            />
            <button
              type="button"
              aria-label={strings.sendButtonLabel}
              onClick={() => handleSend()}
              disabled={submitting || !question.trim() || consent.isBlocked}
              className="button primary h-11 px-4 rounded-lg bg-teal-700 hover:bg-teal-800 text-white font-bold flex items-center justify-center shrink-0 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              data-testid="send-question-button"
            >
              {submitting ? (
                <Loader2 size={16} className="animate-spin" aria-hidden="true" />
              ) : (
                <ArrowRight size={16} aria-hidden="true" />
              )}
            </button>
          </div>
        </div>
      </Card>

      <p className="disclaimer text-xs text-slate-500 mt-3">{DISCLAIMER}</p>
    </>
  );
}
