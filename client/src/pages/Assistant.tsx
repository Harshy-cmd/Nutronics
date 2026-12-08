import React, { useEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import {
  Sparkles,
  ShieldCheck,
  Info,
  History,
  Plus,
  X,
  Utensils,
  Soup,
  Pill,
  GlassWater,
  Camera,
  Star,
  Check,
  ChevronRight,
} from "lucide-react";
import { api, getAccessToken, restoreSession } from "../api";
import { TrustBadge } from "../components/TrustBadge";
import { TagPill } from "../components/TagPill";
import { CareTeamNotice } from "../components/CareTeamNotice";
import { EmergencyCard } from "../components/EmergencyCard";
import { ConsentModal } from "../components/ConsentModal";
import { LatticeLoader } from "../components/LatticeLoader";
import { VoicePill, type VoicePillStopReason } from "../components/VoicePill";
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
import {
  BlurText,
  ClickSpark,
  DotGridBackground,
  GlassSurface,
  MagicBento,
} from "@/components/motion";
import {
  ThinkingPromptInput,
  type ThinkingStatus,
  type ThinkingStep,
} from "@/components/ui/thinking-prompt-input";

export interface SwapComparisonData {
  title: string;
  currentLabel: string;
  currentBullets: string[];
  recommendedLabel: string;
  recommendedBullets: string[];
  tip?: string;
}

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
  isStreaming?: boolean;
  isError?: boolean;
  swapComparison?: SwapComparisonData | null;
}

export interface StarterPromptCard {
  id: string;
  title: string;
  tag: string;
  prompt: string;
  icon: "bowl" | "plate" | "pill" | "water";
}

export const WELCOME_STARTER_CARDS: StarterPromptCard[] = [
  {
    id: "mango-diabetes",
    title: "Can I eat mango with diabetes?",
    tag: "Glycemic load guide",
    prompt: "Can I eat mango with diabetes?",
    icon: "bowl",
  },
  {
    id: "idli-swap",
    title: "Low-sodium swap for idli",
    tag: "Healthy meal swap",
    prompt: "Low-sodium swap for idli",
    icon: "plate",
  },
  {
    id: "metformin-timing",
    title: "When should I take Metformin?",
    tag: "Medication timing",
    prompt: "When should I take Metformin?",
    icon: "pill",
  },
  {
    id: "hydration-guide",
    title: "Daily hydration guide",
    tag: "Kidney-friendly care",
    prompt: "Daily hydration guide",
    icon: "water",
  },
];

export const STARTER_SUGGESTIONS = WELCOME_STARTER_CARDS.slice(0, 3).map(
  (c) => c.prompt
);

export interface HistoryConversationGroup {
  id: string;
  dateLabel: string;
  title: string;
  messages: ChatMessage[];
}

function groupHistoryMessages(
  items: AssistantHistoryMessage[]
): HistoryConversationGroup[] {
  if (!items || items.length === 0) return [];
  const mapped: ChatMessage[] = items.map((m) => ({
    id: m.id,
    question: m.question,
    answer: m.answer,
    trustLabel: parseTrustLabel(m.trustLabel),
    tags: Array.isArray(m.tags) ? m.tags : [],
    replyKind: m.replyKind || null,
    offlineGuidance: Boolean(m.offlineGuidance),
    reviewState: m.reviewState || "NONE",
    requiresDoctorReview: Boolean(m.requiresDoctorReview),
  }));

  const byDate = new Map<string, ChatMessage[]>();
  mapped.forEach((msg, idx) => {
    const rawAny = items[idx] as any;
    const rawDate = rawAny?.createdAt || rawAny?.created_at;
    let dateLabel = "Saved conversations";
    if (typeof rawDate === "string" && rawDate.trim()) {
      const parsed = new Date(rawDate);
      if (!Number.isNaN(parsed.getTime())) {
        dateLabel = parsed.toLocaleDateString("en-IN", {
          day: "numeric",
          month: "short",
          year: "numeric",
        });
      }
    }
    const group = byDate.get(dateLabel) || [];
    group.push(msg);
    byDate.set(dateLabel, group);
  });

  return Array.from(byDate.entries()).map(([dateLabel, msgs], idx) => ({
    id: `hist-group-${idx}`,
    dateLabel,
    title: msgs[0]?.question || "Past conversation",
    messages: msgs,
  }));
}

function StarterIcon({ type }: { type: StarterPromptCard["icon"] }) {
  const cls = "w-5 h-5 text-[var(--nx-accent)]";
  switch (type) {
    case "bowl":
      return <Utensils className={cls} aria-hidden="true" />;
    case "plate":
      return <Soup className={cls} aria-hidden="true" />;
    case "pill":
      return <Pill className={cls} aria-hidden="true" />;
    case "water":
      return <GlassWater className={cls} aria-hidden="true" />;
  }
}

function SwapComparisonCard({ data }: { data: SwapComparisonData }) {
  return (
    <div className="bg-[var(--nx-surface)] border border-[var(--nx-border)] rounded-xl p-4 my-2 shadow-sm">
      <div className="font-semibold text-sm text-[var(--nx-accent)] mb-3">
        {data.title}
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="bg-[var(--nx-surface-subtle)] border border-[var(--nx-border)] rounded-lg p-3 space-y-1.5">
          <div className="text-xs font-semibold text-[var(--nx-ink)]">
            {data.currentLabel}
          </div>
          <ul className="text-xs text-[var(--nx-ink-muted)] space-y-1 list-disc list-inside m-0 p-0">
            {data.currentBullets.map((b) => (
              <li key={b}>{b}</li>
            ))}
          </ul>
        </div>
        <div className="bg-[var(--nx-success-soft)] border border-[var(--nx-success-border)] rounded-lg p-3 space-y-1.5">
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--nx-accent-soft)] text-[var(--nx-accent)]">
            <Star size={11} className="fill-[var(--nx-accent)]" aria-hidden="true" />
            Recommended
          </span>
          <div className="text-xs font-semibold text-[var(--nx-accent)]">
            {data.recommendedLabel}
          </div>
          <ul className="text-xs text-[var(--nx-ink-secondary)] space-y-1 list-disc list-inside m-0 p-0">
            {data.recommendedBullets.map((b) => (
              <li key={b}>{b}</li>
            ))}
          </ul>
        </div>
      </div>
      {data.tip && (
        <div className="mt-3 bg-[var(--nx-surface-subtle)] border border-[var(--nx-border)] rounded-lg px-3 py-2 text-xs text-[var(--nx-ink-muted)]">
          <span className="font-semibold text-[var(--nx-ink)]">Tip: </span>
          {data.tip}
        </div>
      )}
    </div>
  );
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
  const [suggestions, setSuggestions] = useState<string[]>(STARTER_SUGGESTIONS);
  const [confirmWithdraw, setConfirmWithdraw] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const prefersReduced = useReducedMotion();
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const [composerHint, setComposerHint] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [historyGroups, setHistoryGroups] = useState<HistoryConversationGroup[]>([]);
  const [viewingHistory, setViewingHistory] = useState(false);
  const [statusFeedback, setStatusFeedback] = useState<string | null>(null);
  const [thinkingEnabled, setThinkingEnabled] = useState(true);
  const [thinkingStatus, setThinkingStatus] = useState<ThinkingStatus>("idle");
  const [thinkingSteps, setThinkingSteps] = useState<ThinkingStep[]>([]);
  const [thinkingElapsed, setThinkingElapsed] = useState(0);
  const [reasoningExpanded, setReasoningExpanded] = useState(false);

  const inputRef = useRef<HTMLTextAreaElement>(null);
  const feedEndRef = useRef<HTMLDivElement>(null);
  const recognitionRef = useRef<{ stop: () => void; abort: () => void } | null>(null);
  const voiceBaseQuestionRef = useRef<string>("");
  const userLang = data?.user?.settings?.language;
  const firstName =
    typeof data?.user?.name === "string" && data.user.name.trim()
      ? data.user.name.trim().split(/\s+/)[0]
      : null;
  const userConditions: string[] = Array.isArray(data?.user?.conditions)
    ? data.user.conditions
    : [];
  const profileLabel =
    userConditions.length > 0
      ? `Personalized to your ${userConditions[0]} Care Profile`
      : "Personalized to your Care Profile";
  const strings = getAssistantStrings(userLang);
  const consent = useConsent();

  useEffect(() => {
    if (submitting && feedEndRef.current) {
      const container = feedEndRef.current.closest(".overflow-y-auto");
      if (container) {
        container.scrollTop = container.scrollHeight;
      }
    }
  }, [messages.length, submitting]);

  const fetchHistoryOnDemand = async () => {
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const res = await api<{ messages: AssistantHistoryMessage[] }>(
        "/patient/assistant/history"
      );
      const list = Array.isArray(res?.messages) ? res.messages : [];
      setHistoryGroups(groupHistoryMessages(list));
    } catch {
      setHistoryError("Could not load past chats right now.");
    } finally {
      setHistoryLoading(false);
    }
  };

  const handleToggleHistory = () => {
    const nextOpen = !historyOpen;
    setHistoryOpen(nextOpen);
    if (nextOpen) {
      void fetchHistoryOnDemand();
    }
  };

  const handleNewChat = () => {
    setMessages([]);
    setConversationId(null);
    setViewingHistory(false);
    setHistoryOpen(false);
    setQuestion("");
    setThinkingStatus("idle");
    setThinkingSteps([]);
    setThinkingElapsed(0);
    setReasoningExpanded(false);
    setSuggestions(STARTER_SUGGESTIONS);
    setStatusFeedback("Started a fresh conversation.");
    setAnnouncement("Started a new chat");
    setTimeout(() => {
      inputRef.current?.focus();
    }, 30);
  };

  const handleOpenHistoryGroup = (group: HistoryConversationGroup) => {
    setMessages(group.messages);
    setConversationId(null);
    setViewingHistory(true);
    setHistoryOpen(false);
    setAnnouncement(`Opened past conversation: ${group.title}`);
  };

  const handleSend = async (customQ?: string) => {
    const raw = customQ ?? question;
    const q = raw.trim();
    if (!q || submitting || consent.isBlocked) return;
    if (q.length > 2000) return;

    setComposerHint(null);
    setSubmitting(true);
    setReasoningExpanded(false);
    setThinkingElapsed(0);
    setThinkingStatus(thinkingEnabled ? "thinking" : "answering");
    const clinicalSteps: ThinkingStep[] = thinkingEnabled
      ? [
          { id: "profile", text: `Checking ${profileLabel.toLowerCase()}…`, status: "active" },
          { id: "safety", text: "Reviewing nutrient & medication safety…", status: "active" },
          { id: "draft", text: "Preparing doctor-reviewed guidance", status: "complete" },
        ]
      : [];
    setThinkingSteps(thinkingEnabled ? [clinicalSteps[0]] : []);

    const tempId = "pending-" + Date.now();
    const startTs = Date.now();
    const stepTimers: number[] = [];
    const elapsedTimer = window.setInterval(() => {
      setThinkingElapsed(Math.max(1, Math.round((Date.now() - startTs) / 1000)));
    }, 500);
    if (thinkingEnabled) {
      stepTimers.push(
        window.setTimeout(() => {
          setThinkingSteps([
            { ...clinicalSteps[0], status: "complete" },
            { ...clinicalSteps[1], status: "active" },
          ]);
        }, 450),
        window.setTimeout(() => {
          setThinkingSteps(clinicalSteps.map((s) => ({ ...s, status: "complete" })));
        }, 900),
      );
    }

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
      const apiBase =
        import.meta.env.VITE_API_URL?.trim() ||
        (import.meta.env.DEV ? "http://localhost:4000/api" : "/api");
      const token = getAccessToken();

      const doStreamFetch = (authToken: string | null) =>
        fetch(`${apiBase}/patient/assistant/ask`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "text/event-stream, application/json",
            ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
          },
          body: JSON.stringify({
            message: q,
            conversationId: conversationId || undefined,
            stream: true,
          }),
        });

      let res: AssistantAskResponse | null = null;
      let rawResponse: Response | null = null;

      if (import.meta.env.MODE !== "test") {
        rawResponse = await doStreamFetch(token);
        if (rawResponse.status === 401) {
          await restoreSession();
          rawResponse = await doStreamFetch(getAccessToken());
        }
      }

      if (rawResponse && rawResponse.ok && rawResponse.headers.get("content-type")?.includes("text/event-stream") && rawResponse.body) {
        const reader = rawResponse.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let streamedText = "";

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split("\n\n");
          buffer = frames.pop() ?? "";

          for (const frame of frames) {
            const lines = frame.split("\n");
            let evType = "message";
            let evData = "";
            for (const ln of lines) {
              if (ln.startsWith("event:")) evType = ln.slice(6).trim();
              else if (ln.startsWith("data:")) evData += ln.slice(5).trim();
            }
            if (!evData) continue;
            let payload: any;
            try {
              payload = JSON.parse(evData);
            } catch {
              continue;
            }
            if (evType === "meta" && payload.conversationId) {
              setConversationId(payload.conversationId);
            } else if (evType === "token" && typeof payload.delta === "string") {
              streamedText += payload.delta;
              setThinkingStatus("answering");
              setMessages((prev) =>
                prev.map((item) =>
                  item.id === tempId
                    ? { ...item, isPending: false, isStreaming: true, answer: streamedText }
                    : item
                )
              );
            } else if (evType === "done") {
              res = payload as AssistantAskResponse;
            } else if (evType === "error") {
              throw Object.assign(new Error(payload.error || "Assistant unavailable"), { status: 500 });
            }
          }
        }
        if (!res) {
          throw Object.assign(new Error("Stream ended unexpectedly"), { status: 500 });
        }
      } else if (rawResponse) {
        if (!rawResponse.ok) {
          const errBody = await rawResponse.json().catch(() => ({}));
          throw Object.assign(new Error(errBody?.error || `HTTP ${rawResponse.status}`), { status: rawResponse.status });
        }
        res = (await rawResponse.json()) as AssistantAskResponse;
      } else {
        res = await api("/patient/assistant/ask", {
          method: "POST",
          body: JSON.stringify({
            message: q,
            conversationId: conversationId || undefined,
          }),
        });
      }

      if (!res) {
        throw new Error("Empty assistant response");
      }

      if (res.conversationId) {
        setConversationId(res.conversationId);
      }

      const replyText = res.reply || res.answer || "";
      const isOffline = Boolean(res.offlineGuidance);
      const isTransientOfflineError =
        res.replyKind === "OFFLINE" &&
        isOffline &&
        /temporarily unavailable|could not verify a formatted answer|try again/i.test(replyText);
      const safeTrustLabel = parseTrustLabel(res.trustLabel);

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
                isStreaming: false,
                isError: isTransientOfflineError,
              }
            : item
        )
      );

      setThinkingStatus("done");
      setThinkingSteps((prev) => prev.map((s) => ({ ...s, status: "complete" })));
      setAnnouncement(`Assistant answered: ${replyText.slice(0, 100)}`);
      if (Array.isArray(res.suggestions) && res.suggestions.length === 3) {
        setSuggestions(res.suggestions);
      } else {
        setSuggestions(STARTER_SUGGESTIONS);
      }
      if (refresh) refresh();
    } catch (err: any) {
      const is429 =
        err?.status === 429 || String(err?.message || "").includes("429");
      const isTimeout =
        err?.status === 408 || /timed out|timeout|stream ended/i.test(String(err?.message || ""));
      const errorMessage = is429
        ? strings.rateLimitError
        : isTimeout
          ? "The assistant took too long to respond. Click Retry to try again."
          : err?.message && err.message !== "Assistant unavailable"
            ? `${strings.genericError} (${err.message})`
            : strings.genericError;

      setSuggestions((prev) => (prev.length === 3 ? prev : STARTER_SUGGESTIONS));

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
      setThinkingStatus("done");
      setAnnouncement(`Notice: ${errorMessage}`);
    } finally {
      window.clearInterval(elapsedTimer);
      stepTimers.forEach((t) => window.clearTimeout(t));
      setSubmitting(false);
      setTimeout(() => {
        inputRef.current?.focus();
      }, 50);
    }
  };

  const remainingChars = 2000 - question.length;

  const handleStartVoice = () => {
    voiceBaseQuestionRef.current = question;
    setComposerHint("Listening… speak your question or slide left to cancel.");

    const win = window as unknown as {
      SpeechRecognition?: new () => {
        continuous: boolean;
        interimResults: boolean;
        lang: string;
        onresult: ((ev: { results: ArrayLike<{ 0: { transcript: string } }> }) => void) | null;
        onerror: (() => void) | null;
        start: () => void;
        stop: () => void;
        abort: () => void;
      };
      webkitSpeechRecognition?: new () => {
        continuous: boolean;
        interimResults: boolean;
        lang: string;
        onresult: ((ev: { results: ArrayLike<{ 0: { transcript: string } }> }) => void) | null;
        onerror: (() => void) | null;
        start: () => void;
        stop: () => void;
        abort: () => void;
      };
    };

    const SpeechCtor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechCtor) {
      return;
    }

    try {
      const rec = new SpeechCtor();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = userLang === "hi" ? "hi-IN" : userLang === "kn" ? "kn-IN" : "en-IN";
      rec.onresult = (ev) => {
        const spoken = Array.from(ev.results)
          .map((r) => r[0]?.transcript || "")
          .join(" ")
          .replace(/\s+/g, " ")
          .trim();
        if (!spoken) return;
        const base = voiceBaseQuestionRef.current.trim();
        setQuestion(base ? `${base} ${spoken}` : spoken);
      };
      rec.onerror = () => {
        recognitionRef.current = null;
      };
      rec.start();
      recognitionRef.current = rec;
    } catch {
      recognitionRef.current = null;
    }
  };

  const handleStopVoice = ({ reason }: { reason: VoicePillStopReason; duration: number }) => {
    const rec = recognitionRef.current;
    recognitionRef.current = null;
    if (rec) {
      try {
        if (reason === "cancel") rec.abort();
        else rec.stop();
      } catch {}
    }

    if (reason === "cancel") {
      setQuestion(voiceBaseQuestionRef.current);
      setComposerHint("Voice input cancelled.");
      return;
    }
    if (reason === "mic-denied") {
      setComposerHint("Microphone access is blocked or unavailable — please allow mic permission or type below.");
      return;
    }
    setComposerHint((prev) =>
      prev && prev.startsWith("Listening") ? null : prev,
    );
    inputRef.current?.focus();
  };

  const canCaptureMic =
    typeof navigator !== "undefined" && typeof navigator.mediaDevices?.getUserMedia === "function";

  return (
    <>
      {/* Step 3 Consent Modal */}
      <ConsentModal
        isOpen={consent.isModalOpen}
        consentData={consent.consentData}
        onAgree={async () => {
          await consent.grantConsent();
          setStatusFeedback("AI personalized answers enabled.");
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

      {/* Main Chat Window Workspace */}
      <section
        className="relative flex flex-col bg-[var(--nx-surface-subtle)] border border-[var(--nx-border)] rounded-2xl shadow-sm overflow-hidden min-h-[680px] w-full max-w-full min-w-0"
        data-testid="assistant-workspace"
      >
        <DotGridBackground className="nx-dotgrid-layer" opacity={0.09} style={{ zIndex: 0 }} />
        {/* Top Workspace Bar: History, New Chat & Consent Status */}
        <div
          className="relative z-[1] px-4 sm:px-6 pt-4 pb-3 bg-[var(--nx-surface)] border-b border-[var(--nx-border)] space-y-3"
          style={{ backgroundColor: "var(--nx-surface)", borderColor: "var(--nx-border)" }}
          data-testid="assistant-top-bar"
        >
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleToggleHistory}
                aria-expanded={historyOpen}
                data-testid="open-history-button"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-[var(--nx-border)] bg-[var(--nx-surface-subtle)] text-[var(--nx-ink)] hover:bg-[var(--nx-accent-soft)] hover:border-[var(--nx-accent-border)] hover:text-[var(--nx-accent)] transition-colors"
              >
                <History size={14} aria-hidden="true" />
                History
              </button>
              <button
                type="button"
                onClick={handleNewChat}
                data-testid="new-chat-button"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-[var(--nx-border)] bg-[var(--nx-surface-subtle)] text-[var(--nx-ink)] hover:bg-[var(--nx-accent-soft)] hover:border-[var(--nx-accent-border)] hover:text-[var(--nx-accent)] transition-colors"
              >
                <Plus size={14} aria-hidden="true" />
                New chat
              </button>
              {viewingHistory && (
                <span className="text-[11px] font-medium text-[var(--nx-ink-secondary)] bg-[var(--nx-surface-subtle)] border border-[var(--nx-border)] px-2.5 py-1 rounded-full">
                  Viewing past conversation (read-only)
                </span>
              )}
            </div>

            {/* Consent Granted Status Strip with Revocation Option */}
            {consent.isGranted && (
              <div className="consent-status-strip flex items-center gap-2 text-xs flex-wrap">
                <span className="inline-flex items-center gap-1.5 text-[var(--nx-accent)] font-medium bg-[var(--nx-accent-soft)] border border-[var(--nx-accent-border)] px-2.5 py-1 rounded-full">
                  <ShieldCheck size={14} aria-hidden="true" />
                  <span>{strings.consentBadgeGranted}</span>
                </span>
                {!confirmWithdraw ? (
                  <button
                    type="button"
                    onClick={() => setConfirmWithdraw(true)}
                    className="text-xs text-[var(--nx-ink-muted)] hover:text-[var(--nx-sos)] underline focus-visible:ring-2 focus-visible:ring-[var(--nx-accent)] rounded px-1 transition-colors"
                  >
                    {strings.withdrawConsentButton}
                  </button>
                ) : (
                  <div
                    className="flex items-center gap-2 bg-[var(--nx-warning-soft)] border border-[var(--nx-warning-border)] px-2.5 py-1.5 rounded-lg flex-wrap"
                    role="alert"
                  >
                    <span className="text-[var(--nx-warning)] font-medium text-[11px]">
                      {strings.withdrawConfirmPrompt}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={consent.saving}
                        onClick={async () => {
                          await consent.withdrawConsent();
                          setConfirmWithdraw(false);
                        }}
                        className="text-[11px] py-1 px-2.5 bg-[var(--nx-sos)] hover:bg-[var(--nx-sos-hover)] text-white rounded font-bold"
                      >
                        {consent.saving
                          ? strings.withdrawingButton
                          : strings.withdrawConfirmYes}
                      </button>
                      <button
                        type="button"
                        disabled={consent.saving}
                        onClick={() => setConfirmWithdraw(false)}
                        className="text-[11px] py-1 px-2 rounded bg-[var(--nx-surface)] border border-[var(--nx-border)] text-[var(--nx-ink)] font-medium"
                      >
                        {strings.withdrawConfirmCancel}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Dismissible Soft Mint Alert Banner */}
          {!bannerDismissed && (
            <div
              className="bg-[var(--nx-accent-soft)] border-l-4 border-[var(--nx-accent)] rounded-lg p-3 text-sm flex items-start gap-3"
              role="note"
              data-testid="assistant-top-banner"
            >
              <Sparkles
                size={18}
                className="text-[var(--nx-accent)] shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <p className="text-xs sm:text-sm text-[var(--nx-accent)] m-0 flex-1 leading-relaxed">
                <strong className="font-semibold">
                  A little clarity, whenever you need it.
                </strong>{" "}
                <span className="text-[var(--nx-ink-secondary)]">
                  Ask about foods, meal swaps, or medication timing. New guidance
                  may need your doctor&apos;s review.
                </span>
              </p>
              <button
                type="button"
                aria-label="Dismiss banner"
                onClick={() => setBannerDismissed(true)}
                data-testid="dismiss-banner-button"
                className="text-[var(--nx-accent)]/70 hover:text-[var(--nx-accent)] p-1 rounded-md transition-colors shrink-0"
              >
                <X size={15} aria-hidden="true" />
              </button>
            </div>
          )}

          {/* Persistent AI-Off Banner (when declined/revoked) */}
          {consent.showAiOffBanner && (
            <div
              className="ai-off-banner p-3.5 rounded-xl bg-[var(--nx-surface-subtle)] border border-[var(--nx-border)] text-[var(--nx-ink)] flex items-center justify-between gap-3 flex-wrap"
              role="status"
              data-testid="ai-off-banner"
            >
              <div className="flex items-center gap-2.5">
                <Info
                  size={18}
                  className="text-[var(--nx-ink-muted)] shrink-0"
                  aria-hidden="true"
                />
                <p className="text-xs sm:text-sm font-medium m-0">
                  {strings.aiOffBannerText}
                </p>
              </div>
              <button
                type="button"
                onClick={consent.openModal}
                className="text-xs py-1.5 px-3 rounded-lg bg-[var(--nx-accent)] text-[var(--nx-on-accent)] hover:bg-[var(--nx-accent-hover)] font-semibold whitespace-nowrap transition-colors"
              >
                {strings.turnOnAiButton}
              </button>
            </div>
          )}

          {statusFeedback && (
            <div
              className="nx-inline-feedback is-success !mb-0"
              role="status"
              data-testid="assistant-status-feedback"
            >
              <span>{statusFeedback}</span>
              <button
                type="button"
                onClick={() => setStatusFeedback(null)}
                className="text-xs underline"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Lazy History Drawer / Panel */}
          {historyOpen && (
            <GlassSurface blur={10} backgroundOpacity={0.92} borderRadius={14}>
              <div
                className="p-3.5 space-y-2"
                data-testid="history-panel"
              >
                <div className="flex items-center justify-between">
                  <b className="text-xs text-[var(--nx-ink)]">Past conversations</b>
                  <button
                    type="button"
                    aria-label="Close history"
                    onClick={() => setHistoryOpen(false)}
                    className="text-[var(--nx-ink-muted)] hover:text-[var(--nx-ink)] p-1 rounded"
                  >
                    <X size={14} aria-hidden="true" />
                  </button>
                </div>

                {historyLoading && (
                  <div className="space-y-2 py-2" data-testid="history-skeleton">
                    <div className="flex items-center gap-2 text-xs text-[var(--nx-ink-muted)]">
                      <LatticeLoader
                        label="Loading past chats"
                        status="working"
                        pattern="orbit"
                        grid={3}
                        shape="round"
                        color="var(--nx-accent)"
                        cellSize={4}
                        gap={2}
                        fontSize={12}
                        showTimer={false}
                      />
                    </div>
                    <div className="nx-skeleton-block h-8 w-full" />
                    <div className="nx-skeleton-block h-8 w-4/5" />
                  </div>
                )}

                {!historyLoading && historyError && (
                  <div
                    className="flex items-center justify-between gap-2 text-xs text-[var(--nx-sos)] bg-[var(--nx-sos-soft)] border border-[var(--nx-sos-border)] rounded-lg p-2"
                    role="alert"
                  >
                    <span>{historyError}</span>
                    <button
                      type="button"
                      onClick={() => void fetchHistoryOnDemand()}
                      className="underline font-semibold"
                    >
                      Retry
                    </button>
                  </div>
                )}

                {!historyLoading && !historyError && historyGroups.length === 0 && (
                  <p
                    className="text-xs text-[var(--nx-ink-muted)] py-2 m-0"
                    data-testid="history-empty"
                  >
                    No past chats yet
                  </p>
                )}

                {!historyLoading && !historyError && historyGroups.length > 0 && (
                  <div className="space-y-2 max-h-56 overflow-y-auto">
                    {historyGroups.map((group) => (
                      <div key={group.id} className="space-y-1">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--nx-ink-muted)] px-1">
                          {group.dateLabel}
                        </div>
                        <button
                          type="button"
                          onClick={() => handleOpenHistoryGroup(group)}
                          data-testid="history-group-item"
                          className="w-full text-left p-2.5 rounded-lg bg-[var(--nx-surface)] border border-[var(--nx-border)] hover:border-[var(--nx-accent)] transition-colors flex items-center justify-between gap-2"
                        >
                          <span className="text-xs font-medium text-[var(--nx-ink)] truncate">
                            {group.title}
                          </span>
                          <span className="text-[11px] text-[var(--nx-ink-muted)] shrink-0">
                            {group.messages.length}{" "}
                            {group.messages.length === 1 ? "turn" : "turns"}
                          </span>
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </GlassSurface>
          )}
        </div>

        {/* Scrollable Chat Viewport */}
        <div
          className="flex-1 overflow-y-auto px-4 sm:px-8 py-6 space-y-6"
          data-testid="chat-history"
        >
          {/* STATE 1: EMPTY / WELCOME WORKSPACE */}
          {messages.length === 0 && (
            <div
              className="flex flex-col items-center justify-center text-center py-6 sm:py-10 max-w-2xl mx-auto"
              data-testid="assistant-welcome"
            >
              {/* Glowing AI Orb with Ambient Particles */}
              <div className="relative mb-5">
                {!prefersReduced && (
                  <>
                    <motion.span
                      aria-hidden="true"
                      className="absolute -top-2 -left-3 w-2 h-2 rounded-full"
                      style={{ backgroundColor: "var(--nx-coral)" }}
                      animate={{ y: [0, -7, 0], opacity: [0.35, 0.9, 0.35] }}
                      transition={{ duration: 3.2, repeat: Infinity, ease: "easeInOut" }}
                    />
                    <motion.span
                      aria-hidden="true"
                      className="absolute bottom-1 -right-4 w-1.5 h-1.5 rounded-full"
                      style={{ backgroundColor: "var(--nx-pink)" }}
                      animate={{ y: [0, 6, 0], opacity: [0.3, 0.85, 0.3] }}
                      transition={{ duration: 2.8, repeat: Infinity, ease: "easeInOut", delay: 0.7 }}
                    />
                    <motion.span
                      aria-hidden="true"
                      className="absolute -bottom-2 left-2 w-1.5 h-1.5 rounded-full"
                      style={{ backgroundColor: "#C9A66B" }}
                      animate={{ y: [0, -5, 0], opacity: [0.25, 0.8, 0.25] }}
                      transition={{ duration: 3.6, repeat: Infinity, ease: "easeInOut", delay: 1.3 }}
                    />
                  </>
                )}
                <div
                  className="w-20 h-20 rounded-full border shadow-sm flex items-center justify-center"
                  style={{
                    background: "radial-gradient(circle at 30% 30%, rgba(215, 93, 104, 0.28), rgba(143, 26, 51, 0.14))",
                    borderColor: "var(--nx-accent-border)",
                    boxShadow: "0 0 36px -8px rgba(215, 93, 104, 0.45)",
                  }}
                >
                  <div
                    className="w-11 h-11 rounded-2xl flex items-center justify-center shadow-sm"
                    style={{ backgroundColor: "var(--nx-wine-bright)", color: "#FFFFFF" }}
                  >
                    <Sparkles size={22} aria-hidden="true" />
                  </div>
                </div>
                <span
                  className="absolute -top-1 -right-1 w-6 h-6 rounded-full bg-[var(--nx-surface)] border border-[var(--nx-accent-border)]/50 flex items-center justify-center text-[var(--nx-accent)] shadow-xs"
                  aria-hidden="true"
                >
                  <Sparkles size={12} />
                </span>
              </div>

              <BlurText
                as="h2"
                text={
                  firstName
                    ? `Hi ${firstName}, I'm Nutronics AI`
                    : "Hi there, I'm Nutronics AI"
                }
                className="nx-patient-serif text-3xl sm:text-4xl font-semibold text-[var(--nx-ink)] tracking-tight m-0 justify-center"
              />
              <p className="text-[var(--nx-ink-muted)] text-sm max-w-xl mx-auto mt-2.5 mb-8 leading-relaxed">
                Ask about Indian foods, portion sizes, diabetes or
                kidney-friendly swaps, hydration, and meal timing.
              </p>

              {/* Quick-Starter Prompt Cards (2x2 MagicBento Grid) */}
              <div className="w-full" data-testid="suggestion-chips">
                <div className="text-xs tracking-wider uppercase text-[var(--nx-ink-muted)] font-semibold mb-3">
                  Try asking about:
                </div>
                <MagicBento
                  columns={2}
                  rowHeight={96}
                  gap={12}
                  radius={16}
                  enableBorderGlow
                  enableSpotlight
                  spotlightRadius={260}
                  clickEffect
                  textAutoHide={false}
                  items={WELCOME_STARTER_CARDS.map((card) => ({
                    id: card.id,
                    title: card.title,
                    content: (
                      <button
                        type="button"
                        disabled={submitting || consent.isBlocked}
                        onClick={() => {
                          if (!submitting && !consent.isBlocked) {
                            void handleSend(card.prompt);
                          }
                        }}
                        className="w-full h-full bg-transparent border-0 p-0 cursor-pointer text-left flex items-start gap-3.5 disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        <div className="w-10 h-10 rounded-xl bg-[var(--nx-accent-soft)] flex items-center justify-center shrink-0">
                          <StarterIcon type={card.icon} />
                        </div>
                        <div className="min-w-0 space-y-1.5">
                          <div className="text-sm font-semibold text-[var(--nx-ink)] leading-snug">
                            {card.title}
                          </div>
                          <span className="inline-block text-[11px] font-medium px-2.5 py-0.5 rounded-full bg-[var(--nx-accent-soft)] text-[var(--nx-accent)]">
                            {card.tag}
                          </span>
                        </div>
                      </button>
                    ),
                  }))}
                />
              </div>
            </div>
          )}

          {/* STATE 2: ACTIVE CONVERSATION FLOW */}
          {messages.length > 0 && (
            <div className="max-w-3xl mx-auto space-y-6">
              {messages.map((m, idx) => {
                const isLatest = idx === messages.length - 1;
                return (
                  <div
                    className="space-y-4"
                    key={m.id}
                    data-testid={`chat-turn-${m.id}`}
                  >
                    {/* User Message (Right-aligned) */}
                    <div className="flex justify-end">
                      <div
                        className="bg-[var(--nx-accent-soft)] border border-[var(--nx-accent-border)] text-[var(--nx-ink)] rounded-2xl rounded-tr-sm px-4 py-3 text-sm leading-relaxed max-w-[85%] sm:max-w-[70%] shadow-xs"
                        style={{ whiteSpace: "pre-wrap" }}
                        data-testid="user-bubble"
                      >
                        {m.question}
                      </div>
                    </div>

                    {/* Pending Assistant Indicator with Thinking Steps */}
                    {m.isPending && (
                      <div className="flex items-start gap-3">
                        <div className="w-8 h-8 rounded-full bg-[var(--nx-accent)] text-[var(--nx-on-accent)] flex items-center justify-center shrink-0 mt-0.5">
                          <Sparkles size={15} aria-hidden="true" />
                        </div>
                        <div
                          className="flex-1 max-w-xl bg-[var(--nx-surface)] border border-[var(--nx-border)] text-[var(--nx-ink-muted)] px-4 py-3 rounded-2xl rounded-tl-sm text-sm space-y-2.5 shadow-xs"
                          data-testid="assistant-loading-indicator"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <LatticeLoader
                              label={thinkingEnabled ? "Thinking it through" : strings.assistantLoading}
                              status="working"
                              pattern="orbit"
                              grid={3}
                              shape="round"
                              color="var(--nx-accent)"
                              cellSize={5}
                              gap={2}
                              fontSize={13}
                              showTimer
                            />
                            {thinkingEnabled && (
                              <span className="font-mono text-[11px] tabular-nums text-[var(--nx-ink-muted)]">
                                {thinkingElapsed}s
                              </span>
                            )}
                          </div>
                          {thinkingEnabled && thinkingSteps.length > 0 && (
                            <ol className="relative ml-[7px] border-l border-[var(--nx-border)] pl-5 m-0">
                              {thinkingSteps.map((step) => (
                                <li
                                  key={step.id}
                                  className="relative flex min-h-7 items-center gap-2.5 py-1 text-xs leading-5"
                                >
                                  <span className="absolute -left-[26px] flex size-[11px] items-center justify-center rounded-full bg-[var(--nx-surface)] ring-4 ring-[var(--nx-surface)]">
                                    {step.status === "complete" ? (
                                      <Check className="size-3 text-[var(--nx-emerald)]" aria-label="Complete" />
                                    ) : (
                                      <span className="size-1.5 rounded-full bg-[var(--nx-accent)] motion-safe:animate-pulse" />
                                    )}
                                  </span>
                                  <span className={step.status === "active" ? "text-[var(--nx-ink)] font-medium" : "text-[var(--nx-ink-muted)]"}>
                                    {step.text}
                                  </span>
                                </li>
                              ))}
                            </ol>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Emergency Card Path */}
                    {!m.isPending && m.answer && m.replyKind === "EMERGENCY" && (
                      <div className="w-full">
                        <EmergencyCard reply={m.answer} lang={userLang} />
                      </div>
                    )}

                    {/* Standard AI Message (Left-aligned) */}
                    {!m.isPending && m.answer && m.replyKind !== "EMERGENCY" && (
                      <div className="flex items-start gap-3">
                        <div className="w-8 h-8 rounded-full bg-[var(--nx-accent)] text-white flex items-center justify-center shrink-0 mt-1 shadow-xs">
                          <Sparkles size={15} aria-hidden="true" />
                        </div>
                        <div className="flex-1 min-w-0 space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
                            <div className="text-xs text-[var(--nx-ink-muted)] font-medium">
                              <span className="text-[var(--nx-accent)] font-semibold">
                                Nutronics AI
                              </span>{" "}
                              • {profileLabel}
                            </div>
                            {isLatest && !viewingHistory && thinkingSteps.length > 0 && (
                              <button
                                type="button"
                                aria-expanded={reasoningExpanded}
                                onClick={() => setReasoningExpanded((prev) => !prev)}
                                className="inline-flex items-center gap-1.5 rounded-full border border-[var(--nx-border)] bg-[var(--nx-surface)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--nx-ink-muted)] hover:text-[var(--nx-ink)] transition-colors"
                              >
                                <Sparkles size={11} className="text-[var(--nx-accent)]" aria-hidden="true" />
                                <span>Thought for {Math.max(1, thinkingElapsed)}s</span>
                                <ChevronRight
                                  size={12}
                                  className={`transition-transform ${reasoningExpanded ? "rotate-90" : ""}`}
                                  aria-hidden="true"
                                />
                              </button>
                            )}
                          </div>
                          {isLatest && !viewingHistory && reasoningExpanded && thinkingSteps.length > 0 && (
                            <div className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] px-3.5 py-2">
                              <ol className="relative ml-[7px] border-l border-[var(--nx-border)] pl-5 m-0">
                                {thinkingSteps.map((step) => (
                                  <li key={step.id} className="relative flex min-h-7 items-center gap-2.5 py-1 text-xs">
                                    <span className="absolute -left-[26px] flex size-[11px] items-center justify-center rounded-full bg-[var(--nx-surface)] ring-4 ring-[var(--nx-surface)]">
                                      <Check className="size-3 text-[var(--nx-emerald)]" aria-hidden="true" />
                                    </span>
                                    <span className="text-[var(--nx-ink-muted)]">{step.text}</span>
                                  </li>
                                ))}
                              </ol>
                            </div>
                          )}

                          <motion.div
                            initial={prefersReduced || !isLatest ? false : { opacity: 0, y: 4 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
                            className="bg-[var(--nx-surface)] border border-[var(--nx-border)] text-[var(--nx-ink)] p-4 rounded-2xl rounded-tl-sm text-sm leading-relaxed space-y-3 shadow-xs"
                            data-testid="assistant-bubble"
                          >
                            <div
                              style={{ whiteSpace: "pre-wrap" }}
                              data-testid="assistant-reply-text"
                            >
                              {m.answer}
                              {m.isStreaming && (
                                <span
                                  aria-hidden="true"
                                  className="inline-block w-1.5 h-4 ml-1 align-middle bg-[var(--nx-accent)] animate-pulse rounded-xs"
                                />
                              )}
                            </div>

                            {m.isError && (
                              <button
                                type="button"
                                disabled={submitting || consent.isBlocked}
                                onClick={() => void handleSend(m.question)}
                                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg border border-[var(--nx-accent-border)] bg-[var(--nx-accent-soft)] text-xs font-semibold text-[var(--nx-accent)]"
                                data-testid="assistant-retry-button"
                              >
                                Retry question
                              </button>
                            )}

                            {m.swapComparison && (
                              <SwapComparisonCard data={m.swapComparison} />
                            )}

                            {/* Trust Badge & Neutral Tags */}
                            {(m.trustLabel ||
                              (m.tags && m.tags.length > 0)) && (
                              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                                {m.reviewState !== "REJECTED" && m.trustLabel && (
                                  <TrustBadge
                                    label={m.trustLabel}
                                    lang={userLang}
                                  />
                                )}
                                {m.tags.map((tag) => (
                                  <TagPill
                                    key={tag}
                                    tag={tag}
                                    lang={userLang}
                                  />
                                ))}
                              </div>
                            )}

                            {/* Care Team Notice */}
                            <CareTeamNotice
                              trustLabel={m.trustLabel}
                              reviewState={m.reviewState}
                              requiresDoctorReview={m.requiresDoctorReview}
                              offlineGuidance={m.offlineGuidance}
                              aiConsentOff={!consent.isGranted}
                              lang={userLang}
                            />
                          </motion.div>

                          {/* Dynamic Follow-up Action Pills after latest reply */}
                          {isLatest && !viewingHistory && (
                            <div
                              className="flex flex-wrap items-center gap-2 pt-1"
                              data-testid="suggestion-chips"
                            >
                              {suggestions.map((suggestion) => (
                                <button
                                  key={suggestion}
                                  type="button"
                                  disabled={submitting || consent.isBlocked}
                                  onClick={() => {
                                    if (!submitting && !consent.isBlocked) {
                                      void handleSend(suggestion);
                                    }
                                  }}
                                  className="bg-[var(--nx-surface)] border border-[var(--nx-border)] rounded-full px-3.5 py-1.5 text-xs font-medium text-[var(--nx-accent)] hover:bg-[var(--nx-accent-soft)] hover:border-[var(--nx-accent-border)] transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                                >
                                  {suggestion}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
              <div ref={feedEndRef} />
            </div>
          )}
        </div>

        {/* Bottom Unified ThinkingPromptInput Composer (Sticky) */}
        <div className="relative z-[1] px-4 sm:px-8 pb-4 pt-2 bg-gradient-to-t from-[var(--nx-surface-subtle)] via-[var(--nx-surface-subtle)] to-transparent">
          <div className="max-w-3xl mx-auto w-full space-y-1.5">
            {composerHint && (
              <div className="px-2 text-[11px] text-[var(--nx-accent)] font-medium">
                {composerHint}
              </div>
            )}
            <ThinkingPromptInput
              hideTranscript
              status={thinkingStatus}
              value={question}
              onValueChange={setQuestion}
              think={thinkingEnabled}
              onThinkChange={setThinkingEnabled}
              onSubmit={(val) => void handleSend(val)}
              disabled={consent.isBlocked}
              inputId="assistant-question-input"
              inputAriaLabel={strings.inputPlaceholder}
              inputAriaDescribedBy="char-counter"
              maxLength={2000}
              placeholder={
                consent.isBlocked
                  ? strings.chatBlockedPlaceholder
                  : "Ask about a food, meal swap, or care plan..."
              }
              followUpPlaceholder={
                consent.isBlocked
                  ? strings.chatBlockedPlaceholder
                  : "Ask a follow-up or try another swap..."
              }
              sendButtonAriaLabel={strings.sendButtonLabel}
              sendButtonTestId="send-question-button"
              leftActions={
                <>
                  <button
                    type="button"
                    title="Snap meal/label"
                    aria-label="Snap meal or label"
                    onClick={() =>
                      setComposerHint(
                        "Meal photo scanning will be available soon — type your food name for now."
                      )
                    }
                    className="p-2 rounded-lg text-[var(--nx-ink-muted)] hover:text-[var(--nx-accent)] hover:bg-[var(--nx-surface-subtle)] transition-colors"
                  >
                    <Camera size={18} aria-hidden="true" />
                  </button>
                  <VoicePill
                    size={34}
                    shape="pill"
                    background="#5B0F18"
                    accentColor="#F8F1E7"
                    iconColor="var(--nx-ink-muted)"
                    reactive={canCaptureMic ? "mic" : "simulated"}
                    disabled={submitting || consent.isBlocked}
                    ariaLabel="Speak your question"
                    title="Speak"
                    onStart={handleStartVoice}
                    onStop={handleStopVoice}
                  />
                </>
              }
              rightMeta={
                <span
                  id="char-counter"
                  className={`text-[11px] tabular-nums ${
                    remainingChars < 100
                      ? "text-[var(--nx-warning)] font-bold"
                      : "text-[var(--nx-ink-muted)]"
                  }`}
                  aria-live="polite"
                >
                  {question.length} / 2000
                </span>
              }
            />
          </div>

          <p className="disclaimer text-xs text-[var(--nx-ink-muted)] text-center mt-2 mb-0">
            {DISCLAIMER}
          </p>
        </div>
      </section>
    </>
  );
}
