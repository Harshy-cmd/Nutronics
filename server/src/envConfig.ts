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
