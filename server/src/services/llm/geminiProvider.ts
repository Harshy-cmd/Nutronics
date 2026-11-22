import { GoogleGenAI, type GenerateContentConfig, type Content, type Part } from "@google/genai";
import {
  type LLMProvider,
  type LLMMessage,
  type LLMRequestOptions,
  type LLMResponse,
  type LLMToolCall,
  type LLMToolDeclaration,
} from "./types.js";
import { ASSISTANT_TOOL_DECLARATIONS } from "../assistant/orchestrator.js";
import {
  globalProviderRateLimiter,
  GlobalProviderRateLimiter,
  GlobalRateLimitExceededError,
  MAX_HTTP_ATTEMPTS_PER_MESSAGE,
  MAX_RETRY_AFTER_MS,
} from "./rateLimiter.js";
import { getAiRequestTimeout } from "../../envConfig.js";

export interface GeminiProviderOptions {
  apiKey?: string;
  model?: string;
  timeoutMs?: number;
  maxRetries?: number;
  retryBaseDelayMs?: number;
  client?: any;
  sleepFn?: (ms: number) => Promise<void>;
  rateLimiter?: GlobalProviderRateLimiter;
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
 */
export function sanitizeGeminiError(err: any): Error {
  const rawMsg = err?.message || String(err);
  const sanitized = rawMsg
    .replace(/AIza[0-9A-Za-z-_]{35}/g, "[REDACTED_API_KEY]")
    .replace(/key=[^&\s]+/gi, "key=[REDACTED_API_KEY]")
    .replace(/x-goog-api-key:\s*[^\s]+/gi, "x-goog-api-key: [REDACTED_API_KEY]");

  const error = new Error(sanitized);
  error.name = err?.name || "Error";
  (error as any).code = err?.code;
  (error as any).status = typeof err?.status === "number" ? err.status : (typeof err?.code === "number" ? err.code : 500);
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
  private timeoutMs: number;
  private maxRetries: number;
  private retryBaseDelayMs: number;
  private client: any;
  private sleepFn?: (ms: number) => Promise<void>;
  private rateLimiter: GlobalProviderRateLimiter;

  constructor(options?: GeminiProviderOptions) {
    this.apiKey = options?.apiKey ?? process.env.GEMINI_API_KEY ?? "";
    this.model = options?.model ?? process.env.GEMINI_MODEL ?? "";
    this.timeoutMs = options?.timeoutMs ?? parseTimeout(process.env.AI_REQUEST_TIMEOUT);
    this.maxRetries = options?.maxRetries ?? 2;
    this.retryBaseDelayMs = options?.retryBaseDelayMs ?? 500;
    this.sleepFn = options?.sleepFn;
    this.rateLimiter = options?.rateLimiter ?? globalProviderRateLimiter;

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

    // Message-level deadline check before initiating call
    if (options?.deadline !== undefined) {
      const remaining = options.deadline - Date.now();
      if (remaining <= 0) {
        const timeoutErr = new Error("Message deadline exceeded before provider call");
        timeoutErr.name = "TimeoutError";
        (timeoutErr as any).code = "PROVIDER_TIMEOUT";
        (timeoutErr as any).status = 408;
        throw sanitizeGeminiError(timeoutErr);
      }
    }

    let lastError: any;
    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      // Check message-level deadline before each attempt
      if (options?.deadline !== undefined) {
        const remaining = options.deadline - Date.now();
        if (remaining <= 0) {
          const timeoutErr = new Error("Message deadline exceeded before provider attempt");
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
        (budgetErr as any).status = 429;
        throw budgetErr;
      }

      if (!this.rateLimiter.tryAcquire()) {
        throw new GlobalRateLimitExceededError();
      }

      budget.totalAttempts++;

      // Each attempt uses min(AI_REQUEST_TIMEOUT, remaining)
      const baseTimeout = options?.timeoutMs !== undefined ? options.timeoutMs : this.timeoutMs;
      let attemptTimeout = baseTimeout;
      if (options?.deadline !== undefined) {
        const remaining = options.deadline - Date.now();
        if (remaining <= 0) {
          const timeoutErr = new Error("Message deadline exceeded before provider call");
          timeoutErr.name = "TimeoutError";
          (timeoutErr as any).code = "PROVIDER_TIMEOUT";
          (timeoutErr as any).status = 408;
          throw sanitizeGeminiError(timeoutErr);
        }
        attemptTimeout = Math.min(baseTimeout, remaining);
      }

      try {
        return await this.executeCall(messages, {
          ...options,
          timeoutMs: attemptTimeout,
        });
      } catch (err: any) {
        lastError = err;

        // Terminal errors must not be retried: PROVIDER_TIMEOUT, budget-exceeded, RPM-exceeded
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

        if (isTimeout || isBudgetExceeded || isRpmExceeded) {
          throw sanitizeGeminiError(err);
        }

        const status = err?.status || err?.code || 0;
        // Retry policy: retry ONLY on 429 and 5xx
        const isRetryable =
          status === 429 ||
          (typeof status === "number" && status >= 500 && status < 600) ||
          String(err?.message || "").includes("429") ||
          String(err?.message || "").includes("503");

        if (isRetryable && attempt < this.maxRetries) {
          if (budget.totalAttempts >= budget.maxAttempts) {
            const budgetErr = new Error(
              `TOTAL_HTTP_ATTEMPTS_BUDGET_EXCEEDED: Exceeded ceiling of ${budget.maxAttempts} HTTP attempts per user message.`
            );
            (budgetErr as any).code = "TOTAL_HTTP_ATTEMPTS_BUDGET_EXCEEDED";
            (budgetErr as any).status = 429;
            throw budgetErr;
          }

          let delay = this.retryBaseDelayMs * Math.pow(2, attempt);

          // Honor Retry-After header if present (capped at MAX_RETRY_AFTER_MS)
          const retryAfterHeader =
            err?.response?.headers?.["retry-after"] ??
            err?.headers?.["retry-after"] ??
            err?.headers?.get?.("retry-after") ??
            err?.retryAfter;

          if (retryAfterHeader !== undefined && retryAfterHeader !== null) {
            const seconds = Number(retryAfterHeader);
            if (Number.isFinite(seconds) && seconds > 0) {
              delay = Math.min(seconds * 1000, MAX_RETRY_AFTER_MS);
            }
          }

          // Backoff sleeps must be capped by remaining budget
          if (options?.deadline !== undefined) {
            const remaining = options.deadline - Date.now();
            if (remaining <= 0) {
              const timeoutErr = new Error("Message deadline exceeded before retry backoff");
              timeoutErr.name = "TimeoutError";
              (timeoutErr as any).code = "PROVIDER_TIMEOUT";
              (timeoutErr as any).status = 408;
              throw sanitizeGeminiError(timeoutErr);
            }
            delay = Math.min(delay, remaining);
          }

          await sleep(delay);
          continue;
        }
        break;
      }
    }

    throw sanitizeGeminiError(lastError);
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
        const parts: Part[] = [];
        if (msg.content) {
          parts.push({ text: msg.content });
        }
        if (msg.toolCalls && msg.toolCalls.length > 0) {
          for (const tc of msg.toolCalls) {
            parts.push({
              functionCall: {
                id: tc.id,
                name: tc.name,
                args: tc.args || {},
              },
            });
          }
        }
        contents.push({
          role: "model",
          parts: parts.length > 0 ? parts : [{ text: "" }],
        });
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

        contents.push({
          role: "user",
          parts: [
            {
              functionResponse: {
                id: msg.toolCallId,
                name: msg.name || "tool",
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
    config.httpOptions = {
      timeout: timeout > 0 ? timeout : undefined,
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

      const sdkPromise = this.client.models.generateContent({
        model: modelToUse,
        contents,
        config,
      });

      // No-op .catch on the losing SDK promise to avoid unhandled rejections
      // when the SDK promise rejects after the race is lost
      sdkPromise.catch(() => {});

      response = await Promise.race([sdkPromise, timeoutPromise]);
    } finally {
      if (timer) {
        clearTimeout(timer);
      }
    }

    // 4. Parse candidate response
    const candidate = response.candidates?.[0];
    let text = "";
    const toolCalls: LLMToolCall[] = [];

    if (candidate?.content?.parts) {
      for (const part of candidate.content.parts) {
        if (part.text) {
          text += part.text;
        }
        if (part.functionCall) {
          toolCalls.push({
            id: part.functionCall.id || `call_${Math.random().toString(36).slice(2, 9)}`,
            name: part.functionCall.name || "",
            args: (part.functionCall.args as Record<string, any>) || {},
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
      finishReason,
      usage,
    };
  }
}
