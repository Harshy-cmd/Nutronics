export type AppEnvironment = 'development' | 'production' | 'test';

/**
 * Centralized environment resolution for server runtime configuration.
 *
 * Strict security policy: Fail closed by default.
 * Only explicit NODE_ENV === 'development' enables permissive development rules
 * (LAN/loopback CORS, HTTP non-secure cookies).
 * Unset, empty, or unknown values are treated as production-like / fail-closed.
 */
export function getNodeEnv(...args: [string?]): string {
  const env = args.length > 0 ? args[0] : process.env.NODE_ENV;
  return env ? env.trim() : '';
}

/**
 * Returns true strictly and only when NODE_ENV is explicitly 'development'.
 */
export function isDevelopment(...args: [string?]): boolean {
  const env = args.length > 0 ? args[0] : process.env.NODE_ENV;
  return env === 'development';
}

/**
 * Returns true strictly when NODE_ENV is explicitly 'production'.
 */
export function isProduction(...args: [string?]): boolean {
  const env = args.length > 0 ? args[0] : process.env.NODE_ENV;
  return env === 'production';
}

/**
 * Returns true when running in fail-closed / production-like mode.
 * Any environment not explicitly 'development' (including unset/empty)
 * must fail closed (require explicit CORS allowlist, require Secure cookies).
 */
export function isFailClosed(...args: [string?]): boolean {
  return !isDevelopment(...args);
}

/**
 * Safely parses AI_REQUEST_TIMEOUT environment variable or custom timeout.
 * Invalid, negative, zero, or non-finite values safely fall back to 15000ms.
 */
export function getAiRequestTimeout(val?: string | number): number {
  const input = val !== undefined ? val : process.env.AI_REQUEST_TIMEOUT;
  if (input === undefined || input === null || input === "") return 15000;
  const n = typeof input === "number" ? input : Number(input);
  if (!Number.isFinite(n) || isNaN(n) || n <= 0) return 15000;
  return n;
}

/**
 * Safely parses AI_MESSAGE_TIMEOUT environment variable or custom timeout.
 * Invalid, negative, zero, or non-finite values safely fall back to 30000ms.
 */
export function getAiMessageTimeout(val?: string | number): number {
  const input = val !== undefined ? val : process.env.AI_MESSAGE_TIMEOUT;
  if (input === undefined || input === null || input === "") return 30000;
  const n = typeof input === "number" ? input : Number(input);
  if (!Number.isFinite(n) || isNaN(n) || n <= 0) return 30000;
  return n;
}

export const DEFAULT_AI_MIN_DEADLINE_MS = 10000;
export const MAX_AI_MIN_DEADLINE_MS = 600000;

/**
 * Safely parses and validates AI_MIN_DEADLINE_MS environment variable or custom value.
 * Must be a positive finite integer <= 600000ms (default 10000ms).
 * Invalid, negative, zero, non-integer, out-of-range, or non-finite values safely fall back to 10000ms.
 */
export function getAiMinDeadlineMs(val?: string | number): number {
  const input = val !== undefined ? val : process.env.AI_MIN_DEADLINE_MS;
  if (input === undefined || input === null) return DEFAULT_AI_MIN_DEADLINE_MS;
  const normalized = typeof input === "string" ? input.trim() : input;
  if (normalized === "") return DEFAULT_AI_MIN_DEADLINE_MS;
  const n = typeof normalized === "number" ? normalized : Number(normalized);
  if (!Number.isFinite(n) || isNaN(n) || !Number.isInteger(n) || n <= 0 || n > MAX_AI_MIN_DEADLINE_MS) {
    console.warn(
      `[envConfig] Invalid AI_MIN_DEADLINE_MS configured; falling back to default ${DEFAULT_AI_MIN_DEADLINE_MS}ms.`
    );
    return DEFAULT_AI_MIN_DEADLINE_MS;
  }
  return n;
}

/**
 * Parses comma-separated GEMINI_FALLBACK_MODELS into a deduplicated list of model names.
 */
export function getGeminiFallbackModels(val?: string): string[] {
  const input = val !== undefined ? val : process.env.GEMINI_FALLBACK_MODELS;
  if (!input) return [];
  const seen = new Set<string>();
  const models: string[] = [];
  for (const part of input.split(",")) {
    const trimmed = part.trim();
    if (trimmed && !seen.has(trimmed)) {
      seen.add(trimmed);
      models.push(trimmed);
    }
  }
  return models;
}

export const DEFAULT_GEMINI_ATTEMPT_TIMEOUT_MS = 12000;

/**
 * Safely parses GEMINI_ATTEMPT_TIMEOUT_MS (default 12000ms).
 * Ensures one slow upstream call cannot consume the entire message budget.
 */
export function getGeminiAttemptTimeoutMs(val?: string | number): number {
  const input = val !== undefined ? val : process.env.GEMINI_ATTEMPT_TIMEOUT_MS;
  if (input === undefined || input === null || input === "") {
    return DEFAULT_GEMINI_ATTEMPT_TIMEOUT_MS;
  }
  const n = typeof input === "number" ? input : Number(input);
  if (!Number.isFinite(n) || isNaN(n) || n <= 0) {
    return DEFAULT_GEMINI_ATTEMPT_TIMEOUT_MS;
  }
  return n;
}

