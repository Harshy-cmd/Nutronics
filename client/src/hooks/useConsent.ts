import { useState, useEffect, useCallback } from "react";
import { api } from "../api";
import type { ConsentResponse } from "../types";

export interface UseConsentReturn {
  loading: boolean;
  saving: boolean;
  error: string | null;
  consentData: ConsentResponse | null;
  isModalOpen: boolean;
  hasDeclined: boolean;
  isGranted: boolean;
  isBlocked: boolean;
  showAiOffBanner: boolean;
  grantConsent: () => Promise<boolean>;
  declineConsent: () => void;
  withdrawConsent: () => Promise<boolean>;
  openModal: () => void;
  closeModal: () => void;
  retry: () => Promise<void>;
}

export function computeConsentState(
  consentData: ConsentResponse | null,
  isModalOpen: boolean,
  hasDeclined: boolean,
  loading: boolean
) {
  const isGranted = Boolean(
    consentData &&
      consentData.status === "GRANTED" &&
      consentData.version === consentData.requiredVersion
  );

  const isBlocked = !isGranted && isModalOpen;
  const showAiOffBanner = !loading && !isGranted && !isModalOpen;

  return { isGranted, isBlocked, showAiOffBanner };
}

export function useConsent(): UseConsentReturn {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [consentData, setConsentData] = useState<ConsentResponse | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [hasDeclined, setHasDeclined] = useState(false);

  const loadConsent = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api<ConsentResponse>("/patient/consent");
      setConsentData(data);
      const isCurrentlyGranted =
        data.status === "GRANTED" && data.version === data.requiredVersion;

      if (!isCurrentlyGranted) {
        setIsModalOpen(true);
      } else {
        setIsModalOpen(false);
        setHasDeclined(false);
      }
    } catch (err: any) {
      setError(err?.message || "Failed to load consent settings");
      setIsModalOpen(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadConsent();
  }, [loadConsent]);

  const grantConsent = useCallback(async (): Promise<boolean> => {
    if (saving) return false;
    setSaving(true);
    setError(null);
    try {
      const res = await api<{ success: boolean; status: string; version: string }>(
        "/patient/consent",
        {
          method: "POST",
          body: JSON.stringify({ action: "grant" }),
        }
      );

      if (res && res.success) {
        setConsentData((prev) =>
          prev
            ? {
                ...prev,
                status: "GRANTED",
                version: res.version || prev.requiredVersion,
              }
            : {
                status: "GRANTED",
                version: res.version || "1.0",
                requiredVersion: res.version || "1.0",
              }
        );
        setIsModalOpen(false);
        setHasDeclined(false);
        return true;
      }
      return false;
    } catch (err: any) {
      setError(err?.message || "Failed to record consent. Please try again.");
      return false;
    } finally {
      setSaving(false);
    }
  }, [saving]);

  const declineConsent = useCallback(() => {
    setIsModalOpen(false);
    setHasDeclined(true);
    setError(null);
  }, []);

  const withdrawConsent = useCallback(async (): Promise<boolean> => {
    if (saving) return false;
    setSaving(true);
    setError(null);
    try {
      const res = await api<{ success: boolean; status: string; version: string | null }>(
        "/patient/consent",
        {
          method: "POST",
          body: JSON.stringify({ action: "revoke" }),
        }
      );

      if (res && res.success) {
        setConsentData((prev) =>
          prev
            ? {
                ...prev,
                status: "REVOKED",
                version: res.version ?? null,
              }
            : null
        );
        setIsModalOpen(false);
        setHasDeclined(true);
        return true;
      }
      return false;
    } catch (err: any) {
      setError(err?.message || "Failed to withdraw consent. Please try again.");
      return false;
    } finally {
      setSaving(false);
    }
  }, [saving]);

  const openModal = useCallback(() => {
    setError(null);
    setIsModalOpen(true);
  }, []);

  const closeModal = useCallback(() => {
    declineConsent();
  }, [declineConsent]);

  const retry = useCallback(async () => {
    await loadConsent();
  }, [loadConsent]);

  const { isGranted, isBlocked, showAiOffBanner } = computeConsentState(
    consentData,
    isModalOpen,
    hasDeclined,
    loading
  );

  return {
    loading,
    saving,
    error,
    consentData,
    isModalOpen,
    hasDeclined,
    isGranted,
    isBlocked,
    showAiOffBanner,
    grantConsent,
    declineConsent,
    withdrawConsent,
    openModal,
    closeModal,
    retry,
  };
}
