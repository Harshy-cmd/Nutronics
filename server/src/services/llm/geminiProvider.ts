import { GoogleGenAI, type GenerateContentConfig, type Content, type Part } from "@google/genai";
import {
  type LLMProvider,
  type LLMMessage,
  type LLMRequestOptions,
  type LLMResponse,
  type LLMToolCall,
  type LLMToolDeclaration,
  type AttemptTrace,
} from "./types.js";
import { ASSISTANT_TOOL_DECLARATIONS } from "../assistant/orchestrator.js";
import {
  globalProviderRateLimiter,
  GlobalProviderRateLimiter,
  GlobalRateLimitExceededError,
  MAX_HTTP_ATTEMPTS_PER_MESSAGE,
  MAX_RETRY_AFTER_MS,
  MIN_SERVER_DEADLINE_MS,
} from "./rateLimiter.js";
import {
  getAiRequestTimeout,
  getAiMinDeadlineMs,
  getGeminiFallbackModels,
  getGeminiAttemptTimeoutMs,
} from "../../envConfig.js";

export { MIN_SERVER_DEADLINE_MS };

export interface GeminiProviderOptions {
  apiKey?: string;
  model?: string;
  fallbackModels?: string[];
  timeoutMs?: number;
  minDeadlineMs?: number;
  maxRetries?: number;
  retryBaseDelayMs?: number;
  client?: any;
  sleepFn?: (ms: number) => Promise<void>;
  rateLimiter?: GlobalProviderRateLimiter;
  onAttempt?: (trace: AttemptTrace) => void;
}

/**
 * Safely parses AI_REQUEST_TIMEOUT environment variable or custom timeout.
 * Invalid, negative, zero, or non-finite values safely fall back to 15000ms.
 */
export function parseTimeout(val?: string | number): number {
  return getAiRequestTimeout(val);
}

/**
 * Sanitizes errors to strictly prevent leaking API keys, credentials, or sensitive headers.
 * Redacts configured GEMINI_API_KEY by exact literal value (length >= 8) plus
 * generic token patterns for AQ. and AIza prefixed keys, query params, and headers.
 */
export function sanitizeGeminiError(err: any, extraKey?: string): Error {
  const rawMsg = err?.message || (typeof err === "string" ? err : JSON.stringify(err));
  let sanitized = rawMsg;

  // 1. Literal exact replacement for configured GEMINI_API_KEY (when set, length >= 8)
  const configuredKey = process.env.GEMINI_API_KEY;
  if (configuredKey && configuredKey.trim().length >= 8) {
    sanitized = sanitized.replaceAll(configuredKey.trim(), "[REDACTED_API_KEY]");
  }
  if (extraKey && extraKey.trim().length >= 8 && extraKey.trim() !== configuredKey?.trim()) {
    sanitized = sanitized.replaceAll(extraKey.trim(), "[REDACTED_API_KEY]");
  }

  // 2. Generic token patterns for AQ. and AIza prefixed tokens, query params, and headers
  sanitized = sanitized
    .replace(/AQ\.[0-9A-Za-z-_]+/g, "[REDACTED_API_KEY]")
    .replace(/AIza[0-9A-Za-z-_]{35}/g, "[REDACTED_API_KEY]")
    .replace(/key=[^&\s]+/gi, "key=[REDACTED_API_KEY]")
    .replace(/x-goog-api-key:\s*[^\s]+/gi, "x-goog-api-key: [REDACTED_API_KEY]");

  const error = new Error(sanitized);
  error.name = err?.name || "Error";
  (error as any).code = err?.code;
  (error as any).status = typeof err?.status === "number" ? err.status : (typeof err?.code === "number" ? err.code : 500);

  if (err?.stack) {
    let sanitizedStack = err.stack;
    if (configuredKey && configuredKey.trim().length >= 8) {
      sanitizedStack = sanitizedStack.replaceAll(configuredKey.trim(), "[REDACTED_API_KEY]");
    }
    if (extraKey && extraKey.trim().length >= 8 && extraKey.trim() !== configuredKey?.trim()) {
      sanitizedStack = sanitizedStack.replaceAll(extraKey.trim(), "[REDACTED_API_KEY]");
    }
    sanitizedStack = sanitizedStack
      .replace(/AQ\.[0-9A-Za-z-_]+/g, "[REDACTED_API_KEY]")
      .replace(/AIza[0-9A-Za-z-_]{35}/g, "[REDACTED_API_KEY]")
      .replace(/key=[^&\s]+/gi, "key=[REDACTED_API_KEY]")
      .replace(/x-goog-api-key:\s*[^\s]+/gi, "x-goog-api-key: [REDACTED_API_KEY]");
    error.stack = sanitizedStack;
  }

  return error;
}

/**
 * Derives Gemini-compliant tool declarations from verified strict assistant tool definitions,
 * guaranteeing zero patient/user identity parameters.
 */
export function getGeminiToolDeclarations(): LLMToolDeclaration[] {
  // Invariant check: verify no identity parameters exist
  for (const tool of ASSISTANT_TOOL_DECLARATIONS) {
    const propKeys = Object.keys(tool.parameters?.properties || {});
    for (const key of propKeys) {
      if (/user|patient|token|auth/i.test(key)) {
        throw new Error(`Security violation: Tool "${tool.name}" contains identity parameter "${key}"`);
      }
    }
  }
  return ASSISTANT_TOOL_DECLARATIONS;
}

export class GeminiProvider implements LLMProvider {
  public readonly providerName = "GeminiProvider";
  private apiKey: string;
  private model: string;
  private fallbackModels: string[];
  private timeoutMs: number;
  private minDeadlineMs: number;
  private maxRetries: number;
  private retryBaseDelayMs: number;
  private client: any;
  private sleepFn?: (ms: number) => Promise<void>;
  private rateLimiter: GlobalProviderRateLimiter;
  private onAttempt?: (trace: AttemptTrace) => void;

  constructor(options?: GeminiProviderOptions) {
    this.apiKey = options?.apiKey ?? process.env.GEMINI_API_KEY ?? "";
    this.model = options?.model ?? process.env.GEMINI_MODEL ?? "";
    this.fallbackModels = options?.fallbackModels ?? getGeminiFallbackModels();
    const configuredTimeout =
      options?.timeoutMs ??
      (process.env.GEMINI_ATTEMPT_TIMEOUT_MS
        ? getGeminiAttemptTimeoutMs()
        : process.env.AI_REQUEST_TIMEOUT
          ? parseTimeout(process.env.AI_REQUEST_TIMEOUT)
          : getGeminiAttemptTimeoutMs());
    this.timeoutMs = options?.timeoutMs !== undefined ? configuredTimeout : Math.min(configuredTimeout, 7000);
    this.minDeadlineMs =
      options?.minDeadlineMs !== undefined
        ? getAiMinDeadlineMs(options.minDeadlineMs)
        : getAiMinDeadlineMs();
    this.maxRetries = options?.maxRetries ?? 2;
    this.retryBaseDelayMs = options?.retryBaseDelayMs ?? 1000;
    this.sleepFn = options?.sleepFn;
    this.rateLimiter = options?.rateLimiter ?? globalProviderRateLimiter;
    this.onAttempt = options?.onAttempt;

    // Fail-fast startup invariant when AI_ENABLED is set to true
    if (process.env.AI_ENABLED === "true") {
      if (!this.model || this.model.trim() === "" || !this.apiKey || this.apiKey.trim() === "") {
        throw new Error(
          "FATAL: GEMINI_API_KEY and GEMINI_MODEL must be configured when AI_ENABLED='true'"
        );
      }
    }

    if (options?.client) {
      this.client = options.client;
    } else if (this.apiKey) {
      this.client = new GoogleGenAI({ apiKey: this.apiKey });
    }
  }

  /**
   * List available model names from Gemini API.
   */
  public async listModels(): Promise<string[]> {
    if (!this.client) {
      throw new Error("Gemini client is not initialized (missing API key or client instance).");
    }
    const pager = await this.client.models.list();
    const modelNames: string[] = [];
    for await (const m of pager) {
      if (m?.name) {
        modelNames.push(m.name);
      }
    }
    return modelNames;
  }

  /**
   * Primary entry point for generating content with retry backoff and timeout.
   */
  public async generateResponse(
    messages: LLMMessage[],
    options?: LLMRequestOptions
  ): Promise<LLMResponse> {
    if (!this.client) {
      throw new Error("Gemini client is not initialized (missing API key or client instance).");
    }

    const budget = options?.attemptBudget ?? {
      totalAttempts: 0,
      maxAttempts: MAX_HTTP_ATTEMPTS_PER_MESSAGE,
    };

    const sleep =
      options?.sleepFn ??
      this.sleepFn ??
      ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));

    const onAttempt = options?.onAttempt ?? this.onAttempt;

    // Message-level deadline check before initiating call (must be >= this.minDeadlineMs)
    if (options?.deadline !== undefined) {
      const remaining = options.deadline - Date.now();
      if (remaining < this.minDeadlineMs) {
        const timeoutErr = new Error(
          `Message deadline remaining (${remaining}ms) is less than minimum server deadline (${this.minDeadlineMs}ms)`
        );
        timeoutErr.name = "TimeoutError";
        (timeoutErr as any).code = "PROVIDER_TIMEOUT";
        (timeoutErr as any).status = 408;
        throw sanitizeGeminiError(timeoutErr);
      }
    }

    const primaryModel = options?.model || this.model;
    const candidateModels = options?.model
      ? [primaryModel]
      : [primaryModel, ...this.fallbackModels.filter((m) => m && m !== primaryModel)];

    let lastError: any;

    for (let modelIndex = 0; modelIndex < candidateModels.length; modelIndex++) {
      const activeModel = candidateModels[modelIndex];
      const hasMoreFallbackModels = modelIndex < candidateModels.length - 1;

      for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
        // Check message-level deadline before each attempt (must be >= this.minDeadlineMs)
        if (options?.deadline !== undefined) {
          const remaining = options.deadline - Date.now();
          if (remaining < this.minDeadlineMs) {
            const timeoutErr = new Error(
              `Message deadline remaining (${remaining}ms) is less than minimum server deadline (${this.minDeadlineMs}ms)`
            );
            timeoutErr.name = "TimeoutError";
            (timeoutErr as any).code = "PROVIDER_TIMEOUT";
            (timeoutErr as any).status = 408;
            throw sanitizeGeminiError(timeoutErr);
          }
        }

        if (budget.totalAttempts >= budget.maxAttempts) {
          const budgetErr = new Error(
            `TOTAL_HTTP_ATTEMPTS_BUDGET_EXCEEDED: Exceeded ceiling of ${budget.maxAttempts} HTTP attempts per user message.`
          );
          (budgetErr as any).code = "TOTAL_HTTP_ATTEMPTS_BUDGET_EXCEEDED";
          (budgetErr as any).status = budget.lastUpstreamError?.status ?? 429;
          (budgetErr as any).lastUpstreamError = budget.lastUpstreamError;
          (budgetErr as any).attemptsMade = budget.totalAttempts;
          throw budgetErr;
        }

        if (!this.rateLimiter.tryAcquire()) {
          const rpmErr = new GlobalRateLimitExceededError();
          if (budget.lastUpstreamError) {
            (rpmErr as any).lastUpstreamError = budget.lastUpstreamError;
            (rpmErr as any).attemptsMade = budget.totalAttempts;
            (rpmErr as any).status = budget.lastUpstreamError.status ?? 429;
          }
          throw rpmErr;
        }

        budget.totalAttempts++;
        budget.attemptsMade = budget.totalAttempts;

        // Each attempt uses min(baseTimeout, remaining)
        const baseTimeout = options?.timeoutMs !== undefined ? options.timeoutMs : this.timeoutMs;
        let attemptTimeout = baseTimeout;
        if (options?.deadline !== undefined) {
          const remaining = options.deadline - Date.now();
          if (remaining < this.minDeadlineMs) {
            const timeoutErr = new Error(
              `Message deadline remaining (${remaining}ms) is less than minimum server deadline (${this.minDeadlineMs}ms)`
            );
            timeoutErr.name = "TimeoutError";
            (timeoutErr as any).code = "PROVIDER_TIMEOUT";
            (timeoutErr as any).status = 408;
            throw sanitizeGeminiError(timeoutErr);
          }
          attemptTimeout = Math.min(baseTimeout, remaining);
        }

        const effectiveAttemptTimeout = modelIndex > 0 ? Math.min(attemptTimeout, 4500) : attemptTimeout;
        const attemptStartTime = Date.now();
        try {
          const result = await this.executeCall(messages, {
            ...options,
            model: activeModel,
            timeoutMs: effectiveAttemptTimeout,
          });
          const elapsedMs = Date.now() - attemptStartTime;
          if (onAttempt) {
            onAttempt({
              attempt,
              httpStatus: 200,
              elapsedMs,
            });
          }
          console.info("[GeminiProvider] SUCCESS", {
            model: activeModel,
            attempts: budget.totalAttempts,
            modelAttempt: attempt + 1,
            usedFallback: modelIndex > 0,
          });
          return result;
        } catch (err: any) {
          const elapsedMs = Date.now() - attemptStartTime;
          lastError = err;

          const sanitized = sanitizeGeminiError(err);
          const errStatus =
            typeof err?.status === "number"
              ? err.status
              : typeof err?.code === "number"
                ? err.code
                : (sanitized as any).status || 500;

          const upstreamInfo = {
            status: errStatus,
            message: sanitized.message.slice(0, 300),
          };
          budget.lastUpstreamError = upstreamInfo;

          const oneLineError = sanitized.message.replace(/\r?\n/g, " ").slice(0, 200);

          const isTimeout =
            err?.code === "PROVIDER_TIMEOUT" ||
            err?.name === "TimeoutError" ||
            err?.name === "AbortError";

          const isBudgetExceeded =
            err?.code === "TOTAL_HTTP_ATTEMPTS_BUDGET_EXCEEDED" ||
            String(err?.message || "").includes("TOTAL_HTTP_ATTEMPTS_BUDGET_EXCEEDED");

          const isRpmExceeded =
            err?.code === "GLOBAL_RPM_LIMIT_EXCEEDED" ||
            err?.name === "GlobalRateLimitExceededError";

          if (isBudgetExceeded || isRpmExceeded) {
            if (onAttempt) {
              onAttempt({
                attempt,
                httpStatus: errStatus,
                elapsedMs,
                errorDetail: oneLineError,
              });
            }
            (err as any).lastUpstreamError = upstreamInfo;
            (err as any).attemptsMade = budget.totalAttempts;
            throw sanitizeGeminiError(err);
          }

          // Never retry 400, 401, 403, or 404. Log as config errors with BAD_KEY / BAD_MODEL.
          const isNonRetryable4xx =
            errStatus === 400 || errStatus === 401 || errStatus === 403 || errStatus === 404;
          if (isNonRetryable4xx) {
            const reasonCode =
              errStatus === 401 || errStatus === 403
                ? "BAD_KEY"
                : errStatus === 404
                  ? "BAD_MODEL"
                  : "BAD_REQUEST";
            console.error("[GeminiProvider] CONFIG_ERROR", {
              reasonCode,
              status: errStatus,
              model: activeModel,
              error: oneLineError,
            });
            if (onAttempt) {
              onAttempt({
                attempt,
                httpStatus: errStatus,
                elapsedMs,
                errorDetail: `${reasonCode}: ${oneLineError}`,
              });
            }
            (err as any).lastUpstreamError = upstreamInfo;
            (err as any).attemptsMade = budget.totalAttempts;
            if (reasonCode === "BAD_MODEL" && hasMoreFallbackModels) {
              console.warn("[GeminiProvider] FALLBACK_MODEL", {
                fromModel: activeModel,
                toModel: candidateModels[modelIndex + 1],
                reasonCode,
              });
              break;
            }
            throw sanitizeGeminiError(err);
          }

          // Quota exhaustion check: body or message indicates quota exhaustion
          const fullErrStr = `${err?.message || ""} ${JSON.stringify(err?.response || "")} ${JSON.stringify(err?.errorDetails || "")}`;
          const isQuotaExhausted =
            /\bRESOURCE_EXHAUSTED\b/i.test(fullErrStr) ||
            /QuotaFailure/i.test(fullErrStr) ||
            /limit:\s*0|"limit":\s*0/i.test(fullErrStr) ||
            /daily quota/i.test(fullErrStr);

          // Parse Retry-After / retryDelay
          let retryAfterMs: number | undefined;
          const retryAfterHeader =
            err?.response?.headers?.["retry-after"] ??
            err?.headers?.["retry-after"] ??
            err?.headers?.get?.("retry-after") ??
            err?.retryAfter;

          if (retryAfterHeader !== undefined && retryAfterHeader !== null) {
            const seconds = Number(retryAfterHeader);
            if (Number.isFinite(seconds) && seconds > 0) {
              retryAfterMs = seconds * 1000;
            }
          }
          if (retryAfterMs === undefined && err?.retryDelay) {
            const rd = Number(err.retryDelay);
            if (Number.isFinite(rd) && rd > 0) {
              retryAfterMs = rd * 1000;
            }
          }

          // Calculate available budget before next attempt
          let availableForBackoff = Infinity;
          if (options?.deadline !== undefined) {
            const remaining = options.deadline - Date.now();
            availableForBackoff = remaining - this.minDeadlineMs;
          }

          const isTerminal429 =
            errStatus === 429 &&
            (isQuotaExhausted || (retryAfterMs !== undefined && retryAfterMs > availableForBackoff));

          if (isTerminal429) {
            if (onAttempt) {
              onAttempt({
                attempt,
                httpStatus: errStatus,
                elapsedMs,
                errorDetail: `${oneLineError} [TERMINAL_429: ${isQuotaExhausted ? "QUOTA_EXHAUSTED" : "RETRY_AFTER_EXCEEDS_BUDGET"}]`,
                retryAfterMs,
              });
            }
            (err as any).lastUpstreamError = upstreamInfo;
            (err as any).attemptsMade = budget.totalAttempts;
            (err as any).isTerminal429 = true;
            if (hasMoreFallbackModels) {
              console.warn("[GeminiProvider] FALLBACK_MODEL", {
                fromModel: activeModel,
                toModel: candidateModels[modelIndex + 1],
                reasonCode: "TERMINAL_429",
              });
              break;
            }
            throw sanitizeGeminiError(err);
          }

          // Retry policy:
          // - Timeout: 0 retries on the stalled model; fail over immediately to fallback model
          // - 503/504 when a fallback model exists: 0 retries; fail over immediately
          // - 429: up to maxRetries (2) with exponential backoff (~1s, ~3s) + jitter
          // - Other 5xx: at most 1 retry on the model with ~500ms backoff
          const isFastFailoverError = errStatus === 503 || errStatus === 504 || (errStatus >= 500 && errStatus < 600);
          const allowedRetriesForError =
            isTimeout || (hasMoreFallbackModels && (errStatus === 503 || errStatus === 504))
              ? 0
              : errStatus === 429
                ? this.maxRetries
                : Math.min(this.maxRetries, 1);
          const isRetryable =
            (isFastFailoverError || errStatus === 429) &&
            attempt < allowedRetriesForError;

          if (isRetryable) {
            if (budget.totalAttempts >= budget.maxAttempts) {
              const budgetErr = new Error(
                `TOTAL_HTTP_ATTEMPTS_BUDGET_EXCEEDED: Exceeded ceiling of ${budget.maxAttempts} HTTP attempts per user message.`
              );
              (budgetErr as any).code = "TOTAL_HTTP_ATTEMPTS_BUDGET_EXCEEDED";
              (budgetErr as any).status = errStatus;
              (budgetErr as any).lastUpstreamError = upstreamInfo;
              (budgetErr as any).attemptsMade = budget.totalAttempts;
              if (onAttempt) {
                onAttempt({
                  attempt,
                  httpStatus: errStatus,
                  elapsedMs,
                  errorDetail: oneLineError,
                  retryAfterMs,
                });
              }
              throw budgetErr;
            }

            // Backoff:
            // - 503/504/5xx/timeout: short ~500ms + jitter
            // - 429: exponential (~1s, then ~3s) + jitter
            let delay: number;
            if (errStatus === 429) {
              const baseStep = attempt === 0 ? this.retryBaseDelayMs : this.retryBaseDelayMs * 3;
              const jitter = this.retryBaseDelayMs >= 500 ? Math.floor(Math.random() * 250) : 0;
              delay = baseStep + jitter;
            } else {
              const fastBase = this.retryBaseDelayMs >= 500 ? 500 : this.retryBaseDelayMs;
              const jitter = this.retryBaseDelayMs >= 500 ? Math.floor(Math.random() * 150) : 0;
              delay = fastBase + jitter;
            }
            if (retryAfterMs !== undefined) {
              delay = Math.min(retryAfterMs, MAX_RETRY_AFTER_MS);
            }

            if (options?.deadline !== undefined) {
              const remaining = options.deadline - Date.now();
              const maxSleepAllowed = remaining - this.minDeadlineMs;
              if (maxSleepAllowed <= 0) {
                if (hasMoreFallbackModels) {
                  break;
                }
                const timeoutErr = new Error(
                  "Message deadline exhausted: insufficient budget for retry backoff and minimum server deadline"
                );
                timeoutErr.name = "TimeoutError";
                (timeoutErr as any).code = "PROVIDER_TIMEOUT";
                (timeoutErr as any).status = 408;
                if (onAttempt) {
                  onAttempt({
                    attempt,
                    httpStatus: errStatus,
                    elapsedMs,
                    errorDetail: oneLineError,
                    retryAfterMs,
                  });
                }
                throw sanitizeGeminiError(timeoutErr);
              }
              delay = Math.min(delay, maxSleepAllowed);
            }

            if (onAttempt) {
              onAttempt({
                attempt,
                httpStatus: errStatus,
                elapsedMs,
                errorDetail: oneLineError,
                retryAfterMs,
                backoffSleepMs: delay,
              });
            }

            console.warn("[GeminiProvider] RETRY", {
              model: activeModel,
              attempt: attempt + 1,
              maxRetries: this.maxRetries,
              status: errStatus,
              isTimeout,
              backoffMs: delay,
            });
            await sleep(delay);
            continue;
          }

          if (onAttempt) {
            onAttempt({
              attempt,
              httpStatus: errStatus,
              elapsedMs,
              errorDetail: oneLineError,
              retryAfterMs,
            });
          }
          (err as any).lastUpstreamError = upstreamInfo;
          (err as any).attemptsMade = budget.totalAttempts;

          if (hasMoreFallbackModels) {
            console.warn("[GeminiProvider] FALLBACK_MODEL", {
              fromModel: activeModel,
              toModel: candidateModels[modelIndex + 1],
              status: errStatus,
              isTimeout,
            });
            break;
          }

          console.error("[GeminiProvider] ALL_MODELS_FAILED", {
            modelsTried: candidateModels,
            totalAttempts: budget.totalAttempts,
            lastStatus: errStatus,
          });
          break;
        }
      }
    }

    if (lastError) {
      (lastError as any).lastUpstreamError = budget.lastUpstreamError;
      (lastError as any).attemptsMade = budget.totalAttempts;
    }
    const finalErr = sanitizeGeminiError(lastError);
    if (budget.lastUpstreamError) {
      (finalErr as any).lastUpstreamError = budget.lastUpstreamError;
      (finalErr as any).attemptsMade = budget.totalAttempts;
    }
    throw finalErr;
  }

  public async generateStream(
    messages: LLMMessage[],
    options?: LLMRequestOptions
  ): Promise<LLMResponse> {
    return this.generateResponse(messages, options);
  }

  private async executeCall(
    messages: LLMMessage[],
    options?: LLMRequestOptions
  ): Promise<LLMResponse> {
    // 1. Separate system instructions
    const systemMessages = messages.filter((m) => m.role === "system");
    const systemInstruction =
      systemMessages.length > 0 ? systemMessages.map((m) => m.content).join("\n\n") : undefined;

    // 2. Format conversation messages
    const conversationMessages = messages.filter((m) => m.role !== "system");
    const contents: Content[] = [];

    for (const msg of conversationMessages) {
      if (msg.role === "user") {
        contents.push({
          role: "user",
          parts: [{ text: msg.content }],
        });
      } else if (msg.role === "assistant") {
        if (msg.rawParts && Array.isArray(msg.rawParts) && msg.rawParts.length > 0) {
          contents.push({
            role: "model",
            parts: msg.rawParts,
          });
        } else {
          const parts: Part[] = [];
          if (msg.content) {
            parts.push({ text: msg.content });
          }
          if (msg.toolCalls && msg.toolCalls.length > 0) {
            for (const tc of msg.toolCalls) {
              const partObj: any = {
                functionCall: {
                  id: tc.id,
                  name: tc.name,
                  args: tc.args || {},
                },
              };
              if (tc.thoughtSignature) {
                partObj.thoughtSignature = tc.thoughtSignature;
              }
              parts.push(partObj);
            }
          }
          contents.push({
            role: "model",
            parts: parts.length > 0 ? parts : [{ text: "" }],
          });
        }
      } else if (msg.role === "tool") {
        let parsedResponse: Record<string, any>;
        if (typeof msg.content === "string") {
          try {
            parsedResponse = JSON.parse(msg.content);
          } catch {
            parsedResponse = { output: msg.content };
          }
        } else {
          parsedResponse = msg.content ?? {};
        }

        const toolName = msg.name || "search_foods";

        contents.push({
          role: "user",
          parts: [
            {
              functionResponse: {
                id: msg.toolCallId,
                name: toolName,
                response: parsedResponse,
              },
            },
          ],
        });
      }
    }

    // 3. Build generation config
    const config: GenerateContentConfig = {};

    if (systemInstruction) {
      config.systemInstruction = { parts: [{ text: systemInstruction }] };
    }

    config.temperature = options?.temperature !== undefined ? options.temperature : 0.0;
    config.maxOutputTokens = options?.maxTokens !== undefined ? options.maxTokens : 1024;

    if (options?.responseMimeType) {
      config.responseMimeType = options.responseMimeType;
    }

    if (options?.responseSchema) {
      config.responseSchema = options.responseSchema as any;
    }

    const timeout = options?.timeoutMs ?? this.timeoutMs;
    const controller = new AbortController();
    config.abortSignal = controller.signal;

    // SDK retries reduced to 1 (attempts = 1 means 0 retries in pRetry)
    // Server-side timeout (X-Server-Timeout) must strictly never be under this.minDeadlineMs (default 10000ms)
    const floorMs = this.minDeadlineMs;
    let serverTimeout = timeout > 0 ? timeout : floorMs;
    if (timeout <= 0 || timeout < floorMs) {
      serverTimeout = floorMs;
      console.warn(
        `[GeminiProvider] Configured timeout (${timeout}ms) is below AI_MIN_DEADLINE_MS (${floorMs}ms); raising X-Server-Timeout to ${serverTimeout}ms.`
      );
    }
    config.httpOptions = {
      timeout: serverTimeout,
      retryOptions: { attempts: 1 },
    };

    if (options?.tools && Array.isArray(options.tools) && options.tools.length > 0) {
      if ("functionDeclarations" in options.tools[0]) {
        config.tools = options.tools as any;
      } else {
        config.tools = [
          {
            functionDeclarations: options.tools.map((t: any) => ({
              name: t.name,
              description: t.description,
              parameters: t.parameters,
            })),
          },
        ];
      }
    }

    const modelToUse = options?.model || this.model;
    if (/flash/i.test(modelToUse)) {
      (config as any).thinkingConfig = { thinkingBudget: 0 };
    }
    const systemChars = systemInstruction ? systemInstruction.length : 0;
    const contentsChars = JSON.stringify(contents).length;
    const toolsChars = config.tools ? JSON.stringify(config.tools).length : 0;
    const totalChars = systemChars + contentsChars + toolsChars;
    const callPhase = config.tools ? "PASS1_OR_TOOLS" : "PASS2_OR_SYNTHESIS";
    const callStart = Date.now();

    // Execute call via @google/genai client with wall-clock deadline
    let timer: NodeJS.Timeout | undefined;
    let response: any;

    try {
      const timeoutPromise = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          const err = new Error(`Request timed out after ${timeout}ms`);
          err.name = "TimeoutError";
          (err as any).code = "PROVIDER_TIMEOUT";
          (err as any).status = 408;
          reject(err);
        }, timeout);
      });

      if (options?.onToken && !config.tools) {
        const streamTask = (async () => {
          const stream = await this.client.models.generateContentStream({
            model: modelToUse,
            contents,
            config,
          });
          let accText = "";
          let lastUsage: any = undefined;
          let lastFinish: string | undefined = undefined;
          for await (const chunk of stream) {
            const c = chunk?.candidates?.[0];
            if (c?.finishReason) lastFinish = c.finishReason;
            if (chunk?.usageMetadata) lastUsage = chunk.usageMetadata;
            const chunkParts = c?.content?.parts;
            if (Array.isArray(chunkParts)) {
              for (const p of chunkParts) {
                if (typeof p?.text === "string" && p.text.length > 0) {
                  accText += p.text;
                  options.onToken!(p.text);
                }
              }
            }
          }
          return {
            candidates: [
              {
                finishReason: lastFinish || "STOP",
                content: { parts: [{ text: accText }] },
              },
            ],
            usageMetadata: lastUsage,
          };
        })();
        streamTask.catch(() => {});
        response = await Promise.race([streamTask, timeoutPromise]);
      } else {
        const sdkPromise = this.client.models.generateContent({
          model: modelToUse,
          contents,
          config,
        });

        // No-op .catch on the losing SDK promise to avoid unhandled rejections
        // when the SDK promise rejects after the race is lost
        sdkPromise.catch(() => { });

        response = await Promise.race([sdkPromise, timeoutPromise]);
      }
      console.info("[GeminiProvider] CALL_METRICS", {
        phase: callPhase,
        model: modelToUse,
        status: 200,
        elapsedMs: Date.now() - callStart,
        systemChars,
        contentsChars,
        toolsChars,
        totalChars,
        promptTokens: response?.usageMetadata?.promptTokenCount ?? null,
        candidatesTokens: response?.usageMetadata?.candidatesTokenCount ?? null,
      });
    } catch (callErr: any) {
      console.warn("[GeminiProvider] CALL_METRICS", {
        phase: callPhase,
        model: modelToUse,
        status: callErr?.status ?? callErr?.code ?? "ERR",
        elapsedMs: Date.now() - callStart,
        systemChars,
        contentsChars,
        toolsChars,
        totalChars,
        error: String(callErr?.message || "").slice(0, 140),
      });
      throw callErr;
    } finally {
      if (timer) {
        clearTimeout(timer);
      }
    }

    // 4. Parse candidate response
    const candidate = response.candidates?.[0];
    let text = "";
    const toolCalls: LLMToolCall[] = [];
    const rawParts: any[] | undefined = candidate?.content?.parts
      ? JSON.parse(JSON.stringify(candidate.content.parts))
      : undefined;

    if (candidate?.content?.parts) {
      for (const part of candidate.content.parts) {
        if (part.text) {
          text += part.text;
        }
        if (part.functionCall) {
          const thoughtSig =
            (part as any).thoughtSignature ||
            (part.functionCall as any).thoughtSignature;
          toolCalls.push({
            id: part.functionCall.id || `call_${Math.random().toString(36).slice(2, 9)}`,
            name: part.functionCall.name || "",
            args: (part.functionCall.args as Record<string, any>) || {},
            ...(thoughtSig ? { thoughtSignature: thoughtSig } : {}),
          });
        }
      }
    } else if (response.text) {
      text = response.text;
    }

    let finishReason: LLMResponse["finishReason"] = "STOP";
    if (toolCalls.length > 0) {
      finishReason = "TOOL_CALLS";
    } else if (candidate?.finishReason === "MAX_TOKENS") {
      finishReason = "MAX_TOKENS";
    } else if (candidate?.finishReason === "SAFETY") {
      finishReason = "SAFETY";
    }

    const usage = response.usageMetadata
      ? {
        promptTokens: response.usageMetadata.promptTokenCount ?? 0,
        candidatesTokens: response.usageMetadata.candidatesTokenCount ?? 0,
        totalTokens: response.usageMetadata.totalTokenCount ?? 0,
      }
      : undefined;

    return {
      text,
      toolCalls: toolCalls.length > 0 ? toolCalls : undefined,
      rawParts,
      finishReason,
      usage,
    };
  }
}
