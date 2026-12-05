import dotenv from "dotenv";
import path from "node:path";
import fs from "node:fs";
import { getNodeEnv, isProduction } from "./envConfig.js";

// Resolve .env path relative to this file's directory instead of process.cwd()
const rootEnvPath = path.resolve(import.meta.dirname, "../../.env");
const serverEnvPath = path.resolve(import.meta.dirname, "../.env");
const envPath = fs.existsSync(rootEnvPath) ? rootEnvPath : serverEnvPath;

dotenv.config({ path: envPath });

const nodeEnv = getNodeEnv();
const jwtSecret = process.env.JWT_SECRET || "local-development-secret-change-me";

if (
  isProduction() &&
  (!process.env.JWT_SECRET || process.env.JWT_SECRET === "local-development-secret-change-me")
) {
  throw new Error("FATAL: JWT_SECRET must be set to a secure, non-default value in production");
}

const trustProxyEnv = process.env.TRUST_PROXY;
const trustProxy: number | boolean =
  trustProxyEnv === "true" || trustProxyEnv === "1"
    ? 1
    : trustProxyEnv && !isNaN(Number(trustProxyEnv))
      ? Number(trustProxyEnv)
      : false;

const serverDir = path.resolve(import.meta.dirname, "..");

const host = process.env.HOST || (process.env.ALLOW_LAN === "true" ? "0.0.0.0" : "127.0.0.1");

export const config = {
  port: Number(process.env.PORT || 4000),
  host,
  jwtSecret,
  databasePath: path.resolve(
    serverDir,
    process.env.DATABASE_PATH || "data/nutronics.sqlite",
  ),
  uploadsPath: path.resolve(
    serverDir,
    process.env.UPLOADS_PATH?.trim() || "uploads",
  ),
  healthRecordsStoragePath: path.resolve(serverDir, "storage", "health_records"),
  progressPhotosStoragePath: path.resolve(serverDir, "storage", "progress_photos"),
  dishImagesPath: path.resolve(serverDir, "storage", "dish_images"),
  dishImagesManifestPath: path.resolve(serverDir, "data", "dish-images.json"),
  dataPath: path.resolve(serverDir, "data"),
  clientOrigin: process.env.CLIENT_ORIGIN || "http://localhost:5173",
  googleClientId: process.env.GOOGLE_CLIENT_ID || "",
  firebaseProjectId: process.env.FIREBASE_PROJECT_ID || "",
  supabaseCaCertPath: path.resolve(
    serverDir,
    process.env.SUPABASE_CA_CERT_PATH || "certs/supabase-prod-ca-2021.crt",
  ),
  smtpHost: process.env.SMTP_HOST || "",
  smtpPort: Number(process.env.SMTP_PORT || 587),
  smtpUser: process.env.SMTP_USER || "",
  smtpPass: process.env.SMTP_PASS || "",
  smtpFrom: process.env.SMTP_FROM || "Nutronics <noreply@nutronics.org>",
  nodeEnv,
  trustProxy,
};
