import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useInRouterContext } from "react-router-dom";
import {
  AlertTriangle,
  Check,
  Clock,
  Download,
  FileSpreadsheet,
  FileText,
  Heart,
  Mail,
  Phone,
  Plus,
  RotateCcw,
  Shield,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  User,
  X,
} from "lucide-react";
import { api, apiBlob } from "../api";
import { DISCLAIMER } from "../constants";
import { AnimatedContent, BlurText, ClickSpark, MagicBento } from "@/components/motion";

const COMMON_CONDITIONS = [
  "DIABETES",
  "HYPERTENSION",
  "HIGH CHOLESTEROL",
  "PCOS",
  "HYPOTHYROIDISM",
  "KIDNEY CARE",
] as const;

function normalizeConditionsList(items: unknown): string[] {
  if (!Array.isArray(items)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    const clean = String(item || "").trim().toUpperCase();
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
    }
  }
  return out;
}

function parseConditionInput(raw: string): string[] {
  return normalizeConditionsList(raw.split(","));
}

function getInitials(name?: string | null): string {
  const parts = String(name || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return "PT";
  return parts
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join("");
}

function formatActivityAction(action?: string): string {
  const clean = String(action || "account_activity").replace(/_/g, " ").trim();
  if (!clean) return "Account activity";
  return clean.charAt(0).toUpperCase() + clean.slice(1);
}

function formatActivityTime(value?: string): string {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function readStoredUnit<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  try {
    const v = localStorage.getItem(key);
    if (v && (allowed as readonly string[]).includes(v)) {
      return v as T;
    }
  } catch {
    // ignore storage failures in SSR/tests
  }
  return fallback;
}

export function Profile({
  data,
  refresh,
  notify,
}: {
  data: any;
  refresh: () => void;
  notify: (s: string) => void;
}) {
  const inRouter = useInRouterContext();
  const user = data?.user;
  const contacts: any[] = Array.isArray(data?.contacts) ? data.contacts : [];
  const activity: any[] = Array.isArray(data?.activity) ? data.activity : [];

  const [name, setName] = useState<string>(user?.name ?? "");
  const [age, setAge] = useState<string>(
    user?.age != null && Number(user.age) > 0 ? String(user.age) : ""
  );
  const [conditions, setConditions] = useState<string[]>(
    normalizeConditionsList(user?.conditions)
  );
  const [conditionInput, setConditionInput] = useState("");
  const [profileError, setProfileError] = useState<string | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);

  const [weightUnit, setWeightUnit] = useState<"kg" | "lb">(() =>
    user?.settings?.weightUnit === "lb"
      ? "lb"
      : readStoredUnit("nutronics_weight_unit", ["kg", "lb"] as const, "kg")
  );
  const [glucoseUnit, setGlucoseUnit] = useState<"mg/dL" | "mmol/L">(() =>
    user?.settings?.glucoseUnit === "mmol/L"
      ? "mmol/L"
      : readStoredUnit("nutronics_glucose_unit", ["mg/dL", "mmol/L"] as const, "mg/dL")
  );
  const [savingUnits, setSavingUnits] = useState(false);

  const [showAddContact, setShowAddContact] = useState(false);
  const [contactName, setContactName] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [contactRel, setContactRel] = useState("Family");
  const [savingContact, setSavingContact] = useState(false);
  const [deletingContactId, setDeletingContactId] = useState<number | null>(null);

  const [exportingType, setExportingType] = useState<"json" | "csv" | null>(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [requestingDeletion, setRequestingDeletion] = useState(false);
  const [showAllActivity, setShowAllActivity] = useState(false);
  const [profileSuccess, setProfileSuccess] = useState<string | null>(null);

  const contactNameInputRef = useRef<HTMLInputElement>(null);

  // Sync controlled profile fields whenever server user payload arrives or updates
  const userSyncKey = user
    ? `${user.id ?? ""}|${user.name ?? ""}|${user.age ?? ""}|${JSON.stringify(user.conditions || [])}|${JSON.stringify(user.settings || {})}`
    : "";

  useEffect(() => {
    if (!user) return;
    setName(user.name ?? "");
    setAge(user.age != null && Number(user.age) > 0 ? String(user.age) : "");
    setConditions(normalizeConditionsList(user.conditions));
    setConditionInput("");
    setProfileError(null);

    if (user.settings?.weightUnit === "kg" || user.settings?.weightUnit === "lb") {
      setWeightUnit(user.settings.weightUnit);
      try {
        localStorage.setItem("nutronics_weight_unit", user.settings.weightUnit);
      } catch {}
    }
    if (user.settings?.glucoseUnit === "mg/dL" || user.settings?.glucoseUnit === "mmol/L") {
      setGlucoseUnit(user.settings.glucoseUnit);
      try {
        localStorage.setItem("nutronics_glucose_unit", user.settings.glucoseUnit);
      } catch {}
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userSyncKey]);

  // Escape closes open dialogs
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (showAddContact && !savingContact) setShowAddContact(false);
      if (showDeleteConfirm && !requestingDeletion) setShowDeleteConfirm(false);
    };
    if (showAddContact || showDeleteConfirm) {
      document.addEventListener("keydown", onKeyDown);
      return () => document.removeEventListener("keydown", onKeyDown);
    }
  }, [showAddContact, savingContact, showDeleteConfirm, requestingDeletion]);

  const savedConditions = useMemo(
    () => normalizeConditionsList(user?.conditions),
    [user?.conditions]
  );

  const pendingConditionsPreview = useMemo(() => {
    const extra = parseConditionInput(conditionInput);
    return normalizeConditionsList([...conditions, ...extra]);
  }, [conditions, conditionInput]);

  const savedAgeStr = user?.age != null && Number(user.age) > 0 ? String(user.age) : "";
  const isProfileDirty = Boolean(
    user &&
      (name.trim() !== (user.name ?? "").trim() ||
        age.trim() !== savedAgeStr ||
        JSON.stringify(pendingConditionsPreview) !== JSON.stringify(savedConditions))
  );

  const handleAddConditionTokens = (raw: string) => {
    const parsed = parseConditionInput(raw);
    if (parsed.length === 0) return;
    setConditions((prev) => normalizeConditionsList([...prev, ...parsed]));
    setConditionInput("");
  };

  const handleToggleSuggestedCondition = (cond: string) => {
    setConditions((prev) =>
      prev.includes(cond) ? prev.filter((c) => c !== cond) : [...prev, cond]
    );
  };

  const handleRemoveCondition = (cond: string) => {
    setConditions((prev) => prev.filter((c) => c !== cond));
  };

  const handleResetProfile = () => {
    if (!user) return;
    setName(user.name ?? "");
    setAge(savedAgeStr);
    setConditions(savedConditions);
    setConditionInput("");
    setProfileError(null);
  };

  const handleSaveProfile = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setProfileError(null);

    const trimmedName = name.trim();
    if (!trimmedName) {
      setProfileError("Please enter your full name.");
      return;
    }

    const trimmedAge = age.trim();
    let numericAge: number | undefined;
    if (trimmedAge) {
      numericAge = Number(trimmedAge);
      if (!Number.isFinite(numericAge) || numericAge < 1 || numericAge > 120) {
        setProfileError("Please enter a valid age between 1 and 120.");
        return;
      }
      numericAge = Math.round(numericAge);
    }

    const nextConditions = pendingConditionsPreview;
    setSavingProfile(true);
    try {
      await api("/patient/profile", {
        method: "PATCH",
        body: JSON.stringify({
          name: trimmedName,
          ...(numericAge !== undefined ? { age: numericAge } : {}),
          conditions: nextConditions,
        }),
      });
      setConditions(nextConditions);
      setConditionInput("");
      setProfileSuccess("Health profile updated.");
      notify("Profile updated");
      refresh();
    } catch (err) {
      const msg = (err as Error).message || "Could not update profile";
      setProfileError(msg);
      notify(msg);
    } finally {
      setSavingProfile(false);
    }
  };

  const handleUnitChange = async (
    kind: "weightUnit" | "glucoseUnit",
    value: "kg" | "lb" | "mg/dL" | "mmol/L"
  ) => {
    if (kind === "weightUnit") {
      setWeightUnit(value as "kg" | "lb");
      try {
        localStorage.setItem("nutronics_weight_unit", value);
      } catch {}
    } else {
      setGlucoseUnit(value as "mg/dL" | "mmol/L");
      try {
        localStorage.setItem("nutronics_glucose_unit", value);
      } catch {}
    }

    setSavingUnits(true);
    try {
      await api("/patient/profile", {
        method: "PATCH",
        body: JSON.stringify({
          settings: {
            [kind]: value,
          },
        }),
      });
      notify("Display units saved");
      refresh();
    } catch (err) {
      notify((err as Error).message || "Could not save unit preference");
    } finally {
      setSavingUnits(false);
    }
  };

  const handleCreateContact = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!contactName.trim() || contactPhone.trim().length < 5) return;
    setSavingContact(true);
    try {
      await api("/patient/contacts", {
        method: "POST",
        body: JSON.stringify({
          name: contactName.trim(),
          phone: contactPhone.trim(),
          relationship: contactRel,
        }),
      });
      setContactName("");
      setContactPhone("");
      setContactRel("Family");
      setShowAddContact(false);
      setProfileSuccess("Emergency contact added.");
      notify("Emergency contact added");
      refresh();
    } catch (err) {
      notify((err as Error).message || "Could not add contact");
    } finally {
      setSavingContact(false);
    }
  };

  const handleDeleteContact = async (contact: any) => {
    setDeletingContactId(contact.id);
    try {
      await api(`/patient/contacts/${contact.id}`, { method: "DELETE" });
      notify(`Removed ${contact.name}`);
      refresh();
    } catch (err) {
      notify((err as Error).message || "Could not remove contact");
    } finally {
      setDeletingContactId(null);
    }
  };

  const exportData = async () => {
    setExportingType("json");
    try {
      const result = await api("/patient/export");
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(result, null, 2)], { type: "application/json" })
      );
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "nutronics-data-export.json";
      anchor.click();
      URL.revokeObjectURL(url);
      notify("JSON data export downloaded");
    } catch (err) {
      notify((err as Error).message || "Could not export data");
    } finally {
      setExportingType(null);
    }
  };

  const exportCsv = async () => {
    setExportingType("csv");
    try {
      const blob = await apiBlob("/patient/export.csv");
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "nutronics-data-export.csv";
      anchor.click();
      URL.revokeObjectURL(url);
      notify("CSV export downloaded");
    } catch (err) {
      notify((err as Error).message || "Could not export CSV");
    } finally {
      setExportingType(null);
    }
  };

  const handleDeletionRequest = async () => {
    setRequestingDeletion(true);
    try {
      await api("/patient/deletion-request", { method: "POST", body: "{}" });
      setShowDeleteConfirm(false);
      setProfileSuccess("Account deletion request recorded.");
      notify("Account deletion request recorded");
      refresh();
    } catch (err) {
      notify((err as Error).message || "Could not submit deletion request");
    } finally {
      setRequestingDeletion(false);
    }
  };

  // Loading skeleton when navigated here before /patient/profile resolves
  if (!user) {
    return (
      <div className="prof-page">
        <div
          className="space-y-4"
          role="status"
          aria-live="polite"
          data-testid="profile-loading"
        >
          <span className="sr-only">Loading your profile &amp; settings…</span>
          <div className="nx-skeleton-panel">
            <div className="nx-skeleton-block h-8 w-52" />
            <div className="nx-skeleton-block h-4 w-80 max-w-full" />
          </div>
          <div className="nx-skeleton-panel">
            <div className="nx-skeleton-block h-24 w-full" />
          </div>
          <div className="nx-skeleton-panel">
            <div className="nx-skeleton-block h-40 w-full" />
          </div>
        </div>
        <p className="disclaimer">{DISCLAIMER}</p>
      </div>
    );
  }

  const checklist = [
    { key: "name", label: "Full name", done: Boolean(name.trim()) },
    { key: "age", label: "Age", done: Boolean(age.trim() && Number(age) > 0) },
    { key: "conditions", label: "Health conditions", done: pendingConditionsPreview.length > 0 },
    { key: "contacts", label: "Emergency contact", done: contacts.length > 0 },
  ];
  const completedChecks = checklist.filter((c) => c.done).length;
  const ringPct = Math.round((completedChecks / checklist.length) * 100);
  const ringCircumference = 2 * Math.PI * 36;
  const ringOffset = ringCircumference * (1 - ringPct / 100);

  const displayedActivity = showAllActivity ? activity : activity.slice(0, 5);
  const displayName = name.trim() || user.name || "Patient";
  const authLabel = user.auth_provider === "google" ? "Google sign-in" : "Email account";

  return (
    <div className="prof-page">
      <header className="prof-header">
        <div>
          <div className="nx-patient-eyebrow mb-1">07 · PATIENT DOSSIER</div>
          <BlurText as="h1" text="Profile & settings" className="prof-title nx-patient-serif" />
          <p className="prof-subtitle">
            {user.email || "Patient account"} · Manage your care profile, emergency contacts, and data
          </p>
        </div>
        <div className="prof-header-actions">
          <span
            className={`prof-save-pill ${isProfileDirty ? "is-dirty" : "is-saved"}`}
            role="status"
          >
            {isProfileDirty ? "Unsaved profile changes" : "Profile up to date"}
          </span>
          <button
            type="button"
            className="button primary prof-save-top-btn"
            disabled={savingProfile || !isProfileDirty}
            onClick={() => void handleSaveProfile()}
          >
            <Check size={16} aria-hidden="true" />
            {savingProfile ? "Saving…" : "Save profile"}
          </button>
        </div>
      </header>

      <div className="rem-notice-pill" role="note">
        <ShieldCheck size={15} aria-hidden="true" />
        <span>
          Demo workspace: profile, health logs, contacts, and record metadata are stored in the Nutronics backend. Avoid real patient data.
        </span>
      </div>

      {profileSuccess && (
        <div
          className="nx-inline-feedback is-success"
          role="status"
          data-testid="profile-success-banner"
        >
          <span className="inline-flex items-center gap-2">
            <Check size={16} aria-hidden="true" />
            <span>{profileSuccess}</span>
          </span>
          <button
            type="button"
            className="button subtle small"
            onClick={() => setProfileSuccess(null)}
          >
            Dismiss
          </button>
        </div>
      )}

      <AnimatedContent direction="vertical" distance={10} duration={0.25}>
      <MagicBento
        columns={1}
        rowHeight={140}
        gap={14}
        radius={18}
        enableBorderGlow
        enableSpotlight
        spotlightRadius={300}
        clickEffect
        textAutoHide={false}
        items={[
          {
            id: "prof-hero",
            title: displayName,
            content: (
              <section className="prof-hero-card !border-0 !bg-transparent !p-0 !shadow-none" aria-label="Patient profile overview">
        <div className="prof-hero-avatar" aria-hidden="true">
          {getInitials(displayName)}
        </div>
        <div className="prof-hero-copy">
          <div className="prof-hero-eyebrow-row">
            <span className="prof-hero-eyebrow">PATIENT CARE PROFILE</span>
            <span className="prof-hero-provider">{authLabel}</span>
          </div>
          <h2>{displayName}</h2>
          <p>
            {age.trim() ? `${age.trim()} yrs` : "Age not set"} ·{" "}
            {pendingConditionsPreview.length}{" "}
            {pendingConditionsPreview.length === 1 ? "condition" : "conditions"} ·{" "}
            {contacts.length} emergency {contacts.length === 1 ? "contact" : "contacts"}
          </p>
          <div className="prof-hero-tags">
            {pendingConditionsPreview.length > 0 ? (
              pendingConditionsPreview.map((cond) => (
                <span className="prof-hero-tag" key={cond}>
                  {cond}
                </span>
              ))
            ) : (
              <span className="prof-hero-tag is-muted">
                Add health conditions below to tailor diet &amp; AI guidance
              </span>
            )}
          </div>
        </div>
        <div className="prof-hero-actions">
          <button
            type="button"
            className="prof-hero-btn-outline"
            onClick={() => setShowAddContact(true)}
          >
            <Plus size={15} aria-hidden="true" /> Add contact
          </button>
          <button
            type="button"
            className="prof-hero-btn-solid"
            disabled={exportingType !== null}
            onClick={() => void exportData()}
          >
            <Download size={15} aria-hidden="true" />
            {exportingType === "json" ? "Exporting…" : "Export data"}
          </button>
        </div>
      </section>
          ),
        },
      ]}
      />
      </AnimatedContent>

      <div className="prof-layout">
        <div className="prof-main">
          {/* Health & Personal Profile */}
          <section className="prof-card" aria-labelledby="prof-health-heading">
            <div className="prof-card-head">
              <span className="prof-card-icon">
                <User size={18} aria-hidden="true" />
              </span>
              <div>
                <h2 id="prof-health-heading">Health profile</h2>
                <p>Used to personalize your 7-day diet plan and nutrition assistant</p>
              </div>
            </div>

            <form className="prof-form" onSubmit={handleSaveProfile} noValidate>
              <div className="prof-form-grid">
                <label className="prof-field">
                  <span>Full name</span>
                  <input
                    id="prof-name-input"
                    type="text"
                    required
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      if (profileError) setProfileError(null);
                    }}
                    placeholder="Enter your full name"
                  />
                </label>

                <label className="prof-field">
                  <span>Age</span>
                  <input
                    id="prof-age-input"
                    type="number"
                    min={1}
                    max={120}
                    value={age}
                    onChange={(e) => {
                      setAge(e.target.value);
                      if (profileError) setProfileError(null);
                    }}
                    placeholder="e.g. 42"
                  />
                </label>

                <div className="prof-field prof-field-wide">
                  <span>Account email</span>
                  <div className="prof-readonly-field">
                    <Mail size={15} aria-hidden="true" />
                    <span>{user.email || "Not provided"}</span>
                    <em>{authLabel}</em>
                  </div>
                </div>

                <div className="prof-field prof-field-wide">
                  <span>Health conditions</span>

                  {pendingConditionsPreview.length > 0 && (
                    <div className="prof-chips" role="list" aria-label="Selected health conditions">
                      {pendingConditionsPreview.map((cond) => (
                        <span className="prof-chip" role="listitem" key={cond}>
                          <span>{cond}</span>
                          <button
                            type="button"
                            className="prof-chip-remove"
                            aria-label={`Remove ${cond}`}
                            onClick={() => handleRemoveCondition(cond)}
                          >
                            <X size={13} aria-hidden="true" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="prof-condition-entry">
                    <input
                      id="prof-conditions-input"
                      type="text"
                      value={conditionInput}
                      onChange={(e) => setConditionInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === ",") {
                          e.preventDefault();
                          handleAddConditionTokens(conditionInput);
                        }
                      }}
                      placeholder="Type a condition (e.g. Diabetes, Hypertension) and press Enter"
                      aria-label="Add health condition"
                    />
                    <button
                      type="button"
                      className="prof-btn-outline"
                      disabled={!conditionInput.trim()}
                      onClick={() => handleAddConditionTokens(conditionInput)}
                    >
                      <Plus size={15} aria-hidden="true" /> Add
                    </button>
                  </div>

                  <div className="prof-suggested-row" aria-label="Quick add common conditions">
                    <small>Quick add:</small>
                    {COMMON_CONDITIONS.map((cond) => {
                      const active = pendingConditionsPreview.includes(cond);
                      return (
                        <button
                          key={cond}
                          type="button"
                          aria-pressed={active}
                          className={`prof-suggest-pill ${active ? "active" : ""}`}
                          onClick={() => handleToggleSuggestedCondition(cond)}
                        >
                          {active ? <Check size={12} aria-hidden="true" /> : <Plus size={12} aria-hidden="true" />}
                          {cond}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {profileError && (
                <div className="prof-inline-error" role="alert">
                  <AlertTriangle size={15} aria-hidden="true" />
                  <span>{profileError}</span>
                </div>
              )}

              <div className="prof-card-footer">
                <small className="prof-helper-note">
                  Separate multiple conditions with commas or press Enter.
                </small>
                <div className="prof-footer-actions">
                  {isProfileDirty && (
                    <button
                      type="button"
                      className="prof-btn-outline"
                      disabled={savingProfile}
                      onClick={handleResetProfile}
                    >
                      <RotateCcw size={14} aria-hidden="true" /> Discard
                    </button>
                  )}
                  <ClickSpark>
                    <button
                      type="submit"
                      className="button primary prof-btn-primary"
                      disabled={savingProfile}
                    >
                      <Check size={15} aria-hidden="true" />
                      {savingProfile ? "Saving…" : "Save profile"}
                    </button>
                  </ClickSpark>
                </div>
              </div>
            </form>
          </section>

          {/* Emergency Contacts */}
          <section className="prof-card" aria-labelledby="prof-contacts-heading">
            <div className="prof-card-head prof-card-head-split">
              <div className="prof-card-head-left">
                <span className="prof-card-icon">
                  <Heart size={18} aria-hidden="true" />
                </span>
                <div>
                  <h2 id="prof-contacts-heading">Emergency contacts</h2>
                  <p>People you trust to reach quickly from the SOS Emergency dialog</p>
                </div>
              </div>
              <button
                type="button"
                className="prof-btn-outline"
                onClick={() => setShowAddContact(true)}
              >
                <Plus size={15} aria-hidden="true" /> Add contact
              </button>
            </div>

            {contacts.length > 0 ? (
              <div className="prof-contact-list">
                {contacts.map((c: any) => (
                  <article className="prof-contact-row" key={c.id}>
                    <div className="prof-contact-avatar" aria-hidden="true">
                      {getInitials(c.name)}
                    </div>
                    <div className="prof-contact-info">
                      <div className="prof-contact-title-row">
                        <b>{c.name}</b>
                        <span className="prof-rel-pill">{c.relationship}</span>
                      </div>
                      <small className="prof-contact-phone">
                        <Phone size={12} aria-hidden="true" />
                        {c.phone}
                      </small>
                    </div>
                    <div className="prof-contact-actions">
                      <a
                        className="prof-btn-outline prof-btn-sm"
                        href={`sms:${c.phone}`}
                        title={`Message ${c.name}`}
                      >
                        Message
                      </a>
                      <button
                        type="button"
                        className="prof-icon-danger-btn"
                        disabled={deletingContactId === c.id}
                        onClick={() => void handleDeleteContact(c)}
                        aria-label={`Delete ${c.name}`}
                        title="Remove contact"
                      >
                        <Trash2 size={16} aria-hidden="true" />
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            ) : (
              <AnimatedContent direction="vertical" distance={10} duration={0.25}>
                <div className="empty-state-card prof-empty-box">
                  <Heart size={28} aria-hidden="true" />
                  <b>No emergency contacts added yet</b>
                  <p>Add a family member or caregiver so they appear in your SOS Emergency sheet.</p>
                  <ClickSpark>
                    <button
                      type="button"
                      className="button primary"
                      onClick={() => setShowAddContact(true)}
                    >
                      <Plus size={15} aria-hidden="true" /> Add first contact
                    </button>
                  </ClickSpark>
                </div>
              </AnimatedContent>
            )}
          </section>

          {/* Privacy & Data Controls */}
          <section className="prof-card" aria-labelledby="prof-privacy-heading">
            <div className="prof-card-head">
              <span className="prof-card-icon">
                <Shield size={18} aria-hidden="true" />
              </span>
              <div>
                <h2 id="prof-privacy-heading">Privacy &amp; data controls</h2>
                <p>Export a copy of your records or manage account deletion</p>
              </div>
            </div>

            <div className="prof-control-list">
              <div className="prof-control-row">
                <div className="prof-control-copy">
                  <b>Download JSON archive</b>
                  <p>
                    Includes your account profile, health logs, reminders, meal plans, conversations, contacts, SOS events, and record names.
                  </p>
                </div>
                <button
                  type="button"
                  className="button primary prof-btn-primary"
                  disabled={exportingType !== null}
                  onClick={() => void exportData()}
                >
                  <Download size={15} aria-hidden="true" />
                  {exportingType === "json" ? "Downloading…" : "Download my data"}
                </button>
              </div>

              <div className="prof-control-row">
                <div className="prof-control-copy">
                  <b>Download CSV spreadsheet</b>
                  <p>
                    Structured CSV export of your account sections for spreadsheet tools.
                  </p>
                </div>
                <button
                  type="button"
                  className="prof-btn-outline"
                  disabled={exportingType !== null}
                  onClick={() => void exportCsv()}
                >
                  <FileSpreadsheet size={15} aria-hidden="true" />
                  {exportingType === "csv" ? "Downloading…" : "Download CSV"}
                </button>
              </div>

              <div className="prof-control-row">
                <div className="prof-control-copy">
                  <b>Uploaded health files</b>
                  <p>
                    Uploaded PDFs and images are stored separately in private storage and excluded from JSON/CSV bundles.
                  </p>
                </div>
                {inRouter ? (
                  <Link to="/patient/records" className="prof-btn-outline">
                    <FileText size={15} aria-hidden="true" /> Open Health records
                  </Link>
                ) : (
                  <a href="/patient/records" className="prof-btn-outline">
                    <FileText size={15} aria-hidden="true" /> Open Health records
                  </a>
                )}
              </div>

              <div className="prof-control-row is-danger">
                <div className="prof-control-copy">
                  <b>Request account deletion</b>
                  <p>
                    Deletion requests require administrator follow-up (pujerakshay6002@gmail.com) and do not immediately erase data.
                  </p>
                </div>
                <button
                  type="button"
                  className="prof-btn-danger-outline"
                  onClick={() => setShowDeleteConfirm(true)}
                >
                  <AlertTriangle size={15} aria-hidden="true" /> Request account deletion
                </button>
              </div>
            </div>
          </section>
        </div>

        {/* Right Summary & Settings Rail */}
        <aside className="prof-rail" aria-label="Account settings and activity">
          <section className="rem-side-card">
            <h3>Profile completeness</h3>
            <div className="rem-donut-wrap">
              <div className="rem-donut-svg-wrap">
                <svg viewBox="0 0 92 92" aria-hidden="true">
                  <circle className="rem-ring-bg" cx="46" cy="46" r="36" />
                  <circle
                    className="rem-ring-fill"
                    cx="46"
                    cy="46"
                    r="36"
                    strokeDasharray={ringCircumference}
                    strokeDashoffset={ringOffset}
                  />
                </svg>
                <div className="rem-donut-center">
                  <b>
                    {completedChecks}/{checklist.length}
                  </b>
                  <small>ready</small>
                </div>
              </div>
              <ul className="prof-checklist">
                {checklist.map((item) => (
                  <li key={item.key} className={item.done ? "is-done" : ""}>
                    <span className="prof-check-dot" aria-hidden="true">
                      {item.done ? <Check size={11} /> : null}
                    </span>
                    <span>{item.label}</span>
                  </li>
                ))}
              </ul>
            </div>
          </section>

          <section className="rem-side-card">
            <div className="prof-side-title-row">
              <SlidersHorizontal size={16} aria-hidden="true" />
              <h3>Measurement units</h3>
            </div>
            <p className="rem-side-sub">
              Synced with My progress charts and daily check-ins.
            </p>

            <div className="prof-unit-group">
              <span className="prof-unit-label">Weight</span>
              <div className="prof-segmented" role="group" aria-label="Preferred weight unit">
                {(["kg", "lb"] as const).map((unit) => (
                  <button
                    key={unit}
                    type="button"
                    aria-pressed={weightUnit === unit}
                    disabled={savingUnits}
                    className={`prof-seg-btn ${weightUnit === unit ? "active" : ""}`}
                    onClick={() => void handleUnitChange("weightUnit", unit)}
                  >
                    {unit.toUpperCase()}
                  </button>
                ))}
              </div>
            </div>

            <div className="prof-unit-group">
              <span className="prof-unit-label">Blood glucose</span>
              <div className="prof-segmented" role="group" aria-label="Preferred glucose unit">
                {(["mg/dL", "mmol/L"] as const).map((unit) => (
                  <button
                    key={unit}
                    type="button"
                    aria-pressed={glucoseUnit === unit}
                    disabled={savingUnits}
                    className={`prof-seg-btn ${glucoseUnit === unit ? "active" : ""}`}
                    onClick={() => void handleUnitChange("glucoseUnit", unit)}
                  >
                    {unit}
                  </button>
                ))}
              </div>
            </div>
          </section>

          <section className="rem-side-card">
            <div className="prof-side-title-row">
              <Clock size={16} aria-hidden="true" />
              <h3>Recent account activity</h3>
            </div>

            {activity.length > 0 ? (
              <>
                <ul className="prof-activity-list">
                  {displayedActivity.map((event: any, index: number) => (
                    <li
                      className="prof-activity-item"
                      key={`${event.action}-${event.created_at}-${index}`}
                    >
                      <span className="prof-activity-dot" aria-hidden="true" />
                      <div>
                        <b>{formatActivityAction(event.action)}</b>
                        <small>
                          {event.actor_name || "Your account"}
                          {event.created_at ? ` · ${formatActivityTime(event.created_at)}` : ""}
                        </small>
                      </div>
                    </li>
                  ))}
                </ul>
                {activity.length > 5 && (
                  <button
                    type="button"
                    className="prof-btn-outline prof-btn-sm"
                    onClick={() => setShowAllActivity((v) => !v)}
                  >
                    {showAllActivity ? "Show less" : `Show all (${activity.length})`}
                  </button>
                )}
              </>
            ) : (
              <p className="prof-activity-empty">No account activity recorded yet.</p>
            )}
          </section>
        </aside>
      </div>

      {/* Add Emergency Contact Modal */}
      {showAddContact && (
        <div
          className="modal-back"
          onClick={(e) => {
            if (e.target === e.currentTarget && !savingContact) setShowAddContact(false);
          }}
        >
          <div
            className="modal rem-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="prof-contact-modal-title"
          >
            <button
              type="button"
              className="close"
              onClick={() => setShowAddContact(false)}
              aria-label="Close"
              disabled={savingContact}
            >
              <X size={20} aria-hidden="true" />
            </button>
            <div className="eyebrow">NEW CONTACT</div>
            <h2 id="prof-contact-modal-title">Add emergency contact</h2>
            <form onSubmit={handleCreateContact} className="rem-modal-form">
              <label>
                Contact name
                <input
                  ref={contactNameInputRef}
                  required
                  placeholder="e.g. Priya Sharma"
                  value={contactName}
                  onChange={(e) => setContactName(e.target.value)}
                  autoFocus
                />
              </label>

              <label>
                Phone number
                <input
                  type="tel"
                  required
                  minLength={5}
                  placeholder="+91 98765 43210"
                  value={contactPhone}
                  onChange={(e) => setContactPhone(e.target.value)}
                />
              </label>

              <label>
                Relationship
                <select
                  value={contactRel}
                  onChange={(e) => setContactRel(e.target.value)}
                >
                  <option value="Family">Family</option>
                  <option value="Doctor">Doctor / Caregiver</option>
                  <option value="Friend">Friend</option>
                  <option value="Neighbor">Neighbor</option>
                  <option value="Other">Other</option>
                </select>
              </label>

              <div className="modal-actions">
                <button
                  type="button"
                  className="button subtle"
                  onClick={() => setShowAddContact(false)}
                  disabled={savingContact}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="button primary"
                  disabled={savingContact || !contactName.trim() || contactPhone.trim().length < 5}
                >
                  <Check size={16} aria-hidden="true" />{" "}
                  {savingContact ? "Saving…" : "Save contact"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Account Deletion Confirmation Modal */}
      {showDeleteConfirm && (
        <div
          className="modal-back"
          onClick={(e) => {
            if (e.target === e.currentTarget && !requestingDeletion) setShowDeleteConfirm(false);
          }}
        >
          <div
            className="modal rem-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="prof-delete-modal-title"
          >
            <button
              type="button"
              className="close"
              onClick={() => setShowDeleteConfirm(false)}
              aria-label="Close"
              disabled={requestingDeletion}
            >
              <X size={20} aria-hidden="true" />
            </button>
            <div className="eyebrow red">ACCOUNT DELETION</div>
            <h2 id="prof-delete-modal-title">Request account deletion?</h2>
            <p>
              This records a deletion request for administrator follow-up. Your stored health data and files are not immediately erased.
            </p>
            <div className="modal-actions">
              <button
                type="button"
                className="button subtle"
                disabled={requestingDeletion}
                onClick={() => setShowDeleteConfirm(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="button danger"
                disabled={requestingDeletion}
                onClick={() => void handleDeletionRequest()}
              >
                {requestingDeletion ? "Submitting…" : "Submit deletion request"}
              </button>
            </div>
          </div>
        </div>
      )}

      <p className="disclaimer">{DISCLAIMER}</p>
    </div>
  );
}
