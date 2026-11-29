import { config } from "./config.js";
import { isDevelopment } from "./envConfig.js";

export const isAllowedOrigin = (
  origin: string | undefined,
  envOverride?: { nodeEnv?: string; corsAllowedOrigins?: string; clientOrigin?: string }
): boolean => {
  // Requests without Origin header (e.g. mobile apps, curl, same-origin)
  if (!origin) return true;

  // Strict check: permissive rules ONLY when explicitly NODE_ENV === 'development'
  // When NODE_ENV is unset, empty, production, or unknown, fail-closed by default.
  const rawNodeEnv = envOverride && ('nodeEnv' in envOverride) ? envOverride.nodeEnv : process.env.NODE_ENV;
  const isExplicitDev = isDevelopment(rawNodeEnv);
  const clientOrigin = envOverride?.clientOrigin ?? config.clientOrigin;
  const corsAllowedOrigins = envOverride?.corsAllowedOrigins ?? process.env.CORS_ALLOWED_ORIGINS;

  if (!isExplicitDev) {
    if (!corsAllowedOrigins || !corsAllowedOrigins.trim()) {
      // Fail closed when NODE_ENV is unset, production, or unknown with no explicit allowlist
      return false;
    }
    const allowlist = corsAllowedOrigins.split(",").map((s) => s.trim()).filter(Boolean);
    return allowlist.includes(origin);
  }

  // Explicit development mode: allow configured client origin
  if (origin === clientOrigin) return true;

  // Explicit development mode: allow private-network and loopback origins
  const lanPattern =
    /^https?:\/\/(localhost|127\.0\.0\.1|192\.168\.\d{1,3}\.\d{1,3}|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})(:\d+)?$/;
  return lanPattern.test(origin);
};
