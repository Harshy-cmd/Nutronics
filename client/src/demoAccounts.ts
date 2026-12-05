/**
 * Sample dataset demo credentials for local development quick-access controls.
 * Kept in sync with server/src/db/seed.ts.
 */
export const DEMO_ACCOUNTS = {
  patient: "aarav.demo@nutronics.org",
  meera: "meera.demo@nutronics.org",
  kabir: "kabir.demo@nutronics.org",
  doctor: "priya.doctor@nutronics.org",
  admin: "vikram.admin@nutronics.org",
} as const;

export const DEMO_PASSWORD = import.meta.env.VITE_DEMO_PASSWORD || "Nutronics#2026";
