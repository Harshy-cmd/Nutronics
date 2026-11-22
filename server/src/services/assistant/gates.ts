import { userRepository } from "../../db/repositories/userRepository.js";

/**
 * Synthetic Demo Accounts allowed under development testing override
 */
export const SYNTHETIC_DEV_USERS = new Set(["patient-1", "patient-2", "patient-3"]);

/**
 * Gate 1: canCallExternalProvider
 * 
 * Rules:
 * 1. Must have AI_ENABLED === "true".
 * 2. Requires active, valid consent record in patient_consent table via userRepository.hasValidConsent(userId)
 *    (valid, unrevoked, current CURRENT_CONSENT_VERSION).
 * 3. Allowed if AI_PROVIDER_TERMS_VERIFIED === "true".
 * 4. OR in NODE_ENV === "development" with AI_DEV_SYNTHETIC_DATA === "true",
 *    strictly whitelisted to synthetic demo accounts (patient-1, patient-2, patient-3).
 * 5. REAL registered user accounts (e.g. Harsh user-4dd1346f...) or any non-demo user
 *    must NEVER be allowed to dispatch to external LLMs under the dev override!
 */
export function canCallExternalProvider(userId: string): boolean {
  if (process.env.AI_ENABLED !== "true") {
    return false;
  }

  if (!userRepository.hasValidConsent(userId)) {
    return false;
  }

  if (process.env.AI_PROVIDER_TERMS_VERIFIED === "true") {
    return true;
  }

  if (
    process.env.NODE_ENV === "development" &&
    process.env.AI_DEV_SYNTHETIC_DATA === "true" &&
    SYNTHETIC_DEV_USERS.has(userId)
  ) {
    return true;
  }

  return false;
}

/**
 * Gate 2: canSendPatientContext
 * 
 * Rules:
 * 1. Requires canCallExternalProvider(userId) to be true.
 * 2. Requires active, valid consent record in patient_consent table.
 * 3. Requires AI_ALLOW_PATIENT_CONTEXT === "true".
 */
export function canSendPatientContext(userId: string): boolean {
  if (!canCallExternalProvider(userId)) {
    return false;
  }

  if (process.env.AI_ALLOW_PATIENT_CONTEXT !== "true") {
    return false;
  }

  return userRepository.hasValidConsent(userId);
}
