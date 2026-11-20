export type AppEnvironment = 'development' | 'production' | 'test';

/**
 * Centralized environment resolution for server runtime configuration.
 *
 * Defaults to 'development' when NODE_ENV is unset or empty, ensuring local
 * developer commands (`npm run dev`) succeed out of the box with development defaults.
 */
export function getNodeEnv(override?: string): string {
  const env = override !== undefined ? override : process.env.NODE_ENV;
  if (!env || !env.trim()) {
    return 'development';
  }
  return env.trim();
}

/**
 * Returns true if the environment is strictly 'production'.
 */
export function isProduction(override?: string): boolean {
  return getNodeEnv(override) === 'production';
}

/**
 * Returns true if the environment is non-production (e.g. 'development', 'test', or unset).
 * In non-production, loopback and private LAN origins are permitted for development.
 */
export function isDevelopment(override?: string): boolean {
  return !isProduction(override);
}
