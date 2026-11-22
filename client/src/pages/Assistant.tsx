import { useState } from "react";
import { Sparkles, MessageCircle, ArrowRight, ShieldCheck, Info } from "lucide-react";
import { api } from "../api";
import { Card } from "../components/Card";
import { Badge } from "../components/Badge";
import { DISCLAIMER } from "../constants";
import { useConsent } from "../hooks/useConsent";
import { ConsentModal } from "../components/ConsentModal";
import { getAssistantStrings } from "../i18n/assistantStrings";

export function Assistant({
  data,
  refresh,
}: {
  data: any;
  refresh: () => void;
}) {
  const [question, setQuestion] = useState("");
  const [reply, setReply] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [confirmWithdraw, setConfirmWithdraw] = useState(false);

  const userLang = data?.user?.settings?.language;
  const strings = getAssistantStrings(userLang);
  const consent = useConsent();

  const handleSend = async (customQ?: string) => {
    const q = (customQ || question).trim();
    if (!q || loading || consent.isBlocked) return;
    setLoading(true);
    try {
      const r = await api("/patient/assistant/ask", {
        method: "POST",
        body: JSON.stringify({ question: q }),
      });
      setReply(r);
      setQuestion("");
      refresh();
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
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

      <div className="assistant-intro">
        <span className="ai-avatar">
          <Sparkles />
        </span>
        <div>
          <b>A little clarity, whenever you need it.</b>
          <p>
            Ask about a food, a meal swap, or medicine timing. New guidance may
            need your doctor's review.
          </p>
        </div>
      </div>

      {consent.showAiOffBanner && (
        <div
          className="ai-off-banner mb-4 p-4 rounded-xl bg-slate-100 border border-slate-300 text-slate-800 flex items-center justify-between gap-3 flex-wrap"
          role="status"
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

      <Card
        title="Ask your nutrition assistant"
        subtitle="Personalized to your care profile"
        icon={MessageCircle}
      >
        <div className="chat-history">
          {(data?.messages || []).slice(-5).map((m: any) => (
            <div className="chat-pair" key={m.id}>
              <div className="bubble user-bubble">{m.question}</div>
              <div className="bubble assistant-bubble">
                {m.answer}
                <Badge status={m.status} />
              </div>
            </div>
          ))}
          {reply && (
            <div className="bubble assistant-bubble">
              {reply.answer}
              {reply.food && (
                <div className="macro-mini">
                  {reply.food.calories ?? "—"} kcal · {reply.food.proteinG ?? "—"}g protein ·{" "}
                  {reply.food.sodiumMg ?? "—"}mg sodium
                </div>
              )}
              <Badge status={reply.verificationStatus} />
            </div>
          )}
        </div>
        <div className="suggestions">
          {[
            "Can I eat mango with diabetes?",
            "Low-sodium breakfast swap for idli",
            "When should I take Metformin?",
          ].map((x) => (
            <button
              key={x}
              disabled={consent.isBlocked}
              onClick={() => {
                if (!consent.isBlocked) {
                  setQuestion(x);
                  handleSend(x);
                }
              }}
            >
              {x}
            </button>
          ))}
        </div>
        <div className="chat-input">
          <input
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            disabled={loading || consent.isBlocked}
            onKeyDown={async (e) => {
              if (e.key === "Enter" && question && !consent.isBlocked) {
                await handleSend();
              }
            }}
            placeholder={
              consent.isBlocked
                ? strings.chatBlockedPlaceholder
                : "Ask about a food or your care plan…"
            }
          />
          <button
            aria-label="Send question"
            onClick={() => handleSend()}
            disabled={loading || !question.trim() || consent.isBlocked}
          >
            <ArrowRight />
          </button>
        </div>
      </Card>
      <p className="disclaimer">{DISCLAIMER}</p>
    </>
  );
}
