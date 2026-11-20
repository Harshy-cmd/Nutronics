import { config } from "./config.js";
import { isProduction } from "./envConfig.js";

export const isAllowedOrigin = (
  origin: string | undefined,
  envOverride?: { nodeEnv?: string; corsAllowedOrigins?: string; clientOrigin?: string }
): boolean => {
  // Requests without Origin header (e.g. mobile apps, curl, same-origin)
  if (!origin) return true;

  // Strict check: private-network origins allowed only when NODE_ENV !== 'production'
  const inProduction = isProduction(envOverride ? envOverride.nodeEnv : undefined);
  const clientOrigin = envOverride?.clientOrigin ?? config.clientOrigin;
  const corsAllowedOrigins = envOverride?.corsAllowedOrigins ?? process.env.CORS_ALLOWED_ORIGINS;

  if (inProduction) {
    if (!corsAllowedOrigins || !corsAllowedOrigins.trim()) {
      // Fail closed in production when no explicit allowlist is configured
      return false;
    }
    const allowlist = corsAllowedOrigins.split(",").map((s) => s.trim()).filter(Boolean);
    return allowlist.includes(origin);
  }

  // Non-production (development / test / unset): allow configured client origin
  if (origin === clientOrigin) return true;

  // Non-production: allow private-network and loopback origins
  const lanPattern =
    /^https?:\/\/(localhost|127\.0\.0\.1|192\.168\.\d{1,3}\.\d{1,3}|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})(:\d+)?$/;
  return lanPattern.test(origin);
};
