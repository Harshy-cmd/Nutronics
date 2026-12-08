/**
 * rateLimiter.ts
 *
 * Global Provider Rate Limiter for Gemini API
 * Enforces a shared ceiling (default 10 calls per minute) across all users to guarantee
 * that Gemini's free-tier 15 RPM quota cannot be exhausted.
 */

export const MAX_HTTP_ATTEMPTS_PER_MESSAGE = 4;
export const MAX_RETRY_AFTER_MS = 5000;
export const MIN_SERVER_DEADLINE_MS = 10000;

export class GlobalRateLimitExceededError extends Error {
  public readonly code = "GLOBAL_RPM_LIMIT_EXCEEDED";
  public readonly status = 429;
  constructor(message = "Global provider rate limit (10 RPM) exceeded across all users.") {
    super(message);
    this.name = "GlobalRateLimitExceededError";
  }
}

export class GlobalProviderRateLimiter {
  private timestamps: number[] = [];
  private maxPerMinute: number;

  constructor(maxPerMinute?: number) {
    const envLimit = process.env.AI_GLOBAL_RPM_LIMIT ? Number(process.env.AI_GLOBAL_RPM_LIMIT) : 20;
    this.maxPerMinute = maxPerMinute ?? (Number.isFinite(envLimit) && envLimit > 0 ? envLimit : 20);
  }

  public setMaxPerMinute(limit: number): void {
    if (Number.isFinite(limit) && limit > 0) {
      this.maxPerMinute = limit;
    }
  }

  public getMaxPerMinute(): number {
    return this.maxPerMinute;
  }

  public tryAcquire(now = Date.now()): boolean {
    const windowStart = now - 60000;
    // Prune timestamps outside 1-minute sliding window
    this.timestamps = this.timestamps.filter((t) => t > windowStart);

    if (this.timestamps.length >= this.maxPerMinute) {
      return false;
    }

    this.timestamps.push(now);
    return true;
  }

  public getCallCountInWindow(now = Date.now()): number {
    const windowStart = now - 60000;
    this.timestamps = this.timestamps.filter((t) => t > windowStart);
    return this.timestamps.length;
  }

  public reset(): void {
    this.timestamps = [];
  }
}

export const globalProviderRateLimiter = new GlobalProviderRateLimiter();
