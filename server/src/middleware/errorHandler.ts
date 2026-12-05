import type { Request, Response, NextFunction } from "express";
import { isProduction } from "../envConfig.js";

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction,
) {
  const status =
    typeof (err as any)?.status === "number" && (err as any).status >= 400 && (err as any).status < 600
      ? (err as any).status
      : typeof (err as any)?.statusCode === "number" && (err as any).statusCode >= 400 && (err as any).statusCode < 600
        ? (err as any).statusCode
        : 400;
  const rawMessage = err instanceof Error ? err.message : "Unexpected server error";
  const message =
    isProduction() && status >= 500 ? "Unexpected server error" : rawMessage;
  res.status(status).json({ error: message, details: [] });
}
