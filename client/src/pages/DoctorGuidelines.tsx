import { useEffect, useMemo, useState } from "react";
import { api } from "../api";
import { DISCLAIMER } from "../constants";
import {
  AlertIcon,
  BookIcon,
  ChipEditor,
  ConditionIcon,
  EmptyState,
  FloatingSaveBar,
  Pill,
  RangeSlider,
} from "../components/doctor";
import { AnimatedContent, BlurText, DotGridBackground } from "@/components/motion";

interface GuidelineDraft {
  maxSugarGPerMeal: number;
  maxSodiumMgPerDay: number;
  maxCaloriesPerDay: number;
  minFiberGPerDay: number;
  allowedFoodsNote: string;
  avoidChips: string[];
  avoidEdited: boolean;
  rulesList: string[];
}

function formatConditionName(condition: string): string {
  const upper = String(condition || "").toUpperCase();
  if (upper === "CKD") return "CKD";
  return upper
    .replace(/_/g, " ")
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function parseAvoidNoteToChips(note?: string): string[] {
  const raw = String(note || "").trim();
  if (!raw) return [];
  const parts = raw
    .split(/[;,]|\band\b/gi)
    .map((p) => p.replace(/\.$/, "").trim())
    .filter(Boolean);
  return parts.length > 0 ? parts : [raw];
}

function buildDraft(guideline: any): GuidelineDraft {
  return {
    maxSugarGPerMeal: Number(guideline?.maxSugarGPerMeal ?? 0),
    maxSodiumMgPerDay: Number(guideline?.maxSodiumMgPerDay ?? 0),
    maxCaloriesPerDay: Number(guideline?.maxCaloriesPerDay ?? 0),
    minFiberGPerDay: Number(guideline?.minFiberGPerDay ?? 0),
    allowedFoodsNote: String(guideline?.allowedFoodsNote || ""),
    avoidChips: parseAvoidNoteToChips(guideline?.avoidFoodsNote),
    avoidEdited: false,
    rulesList: Array.isArray(guideline?.rulesList)
      ? guideline.rulesList.map((r: unknown) => String(r)).filter(Boolean)
      : [],
  };
}

function countFieldChanges(draft: GuidelineDraft, baseline: any): number {
  let changes = 0;
  if (Number(draft.maxSugarGPerMeal) !== Number(baseline.maxSugarGPerMeal)) changes++;
  if (Number(draft.maxSodiumMgPerDay) !== Number(baseline.maxSodiumMgPerDay)) changes++;
  if (Number(draft.maxCaloriesPerDay) !== Number(baseline.maxCaloriesPerDay)) changes++;
  if (Number(draft.minFiberGPerDay) !== Number(baseline.minFiberGPerDay)) changes++;
  if (draft.allowedFoodsNote !== String(baseline.allowedFoodsNote || "")) changes++;
  if (draft.avoidEdited) {
    const joined = draft.avoidChips.join(", ");
    if (joined !== String(baseline.avoidFoodsNote || "")) changes++;
  }
  const baseRules = Array.isArray(baseline.rulesList)
    ? baseline.rulesList.map((r: unknown) => String(r))
    : [];
  if (JSON.stringify(draft.rulesList) !== JSON.stringify(baseRules)) changes++;
  return changes;
}

export function DoctorGuidelines({
  data,
  refresh,
  notify,
}: {
  data: any;
  refresh: () => void;
  notify: (message: string) => void;
}) {
  const guidelines: any[] = useMemo(
    () => (Array.isArray(data?.guidelines) ? data.guidelines : []),
    [data?.guidelines],
  );

  const [selectedCondition, setSelectedCondition] = useState<string>("");
  const [drafts, setDrafts] = useState<Record<string, GuidelineDraft>>({});
  const [saving, setSaving] = useState(false);
  const [assignedCounts, setAssignedCounts] = useState<Record<string, number>>({});
  const [saveFeedback, setSaveFeedback] = useState<{
    kind: "success" | "error";
    text: string;
  } | null>(null);

  // Sync baseline drafts when guidelines load/refresh
  useEffect(() => {
    if (guidelines.length === 0) return;
    setSelectedCondition((prev) =>
      prev && guidelines.some((g) => g.condition === prev)
        ? prev
        : guidelines[0].condition,
    );
    setDrafts(() => {
      const next: Record<string, GuidelineDraft> = {};
      for (const g of guidelines) {
        next[g.condition] = buildDraft(g);
      }
      return next;
    });
  }, [guidelines]);

  // Fetch assigned patients once to display real protocol applicability counts
  useEffect(() => {
    let active = true;
    api<{ patients?: Array<{ conditions?: string[] }> }>("/doctor/dashboard")
      .then((res) => {
        if (!active || !Array.isArray(res?.patients)) return;
        const counts: Record<string, number> = {};
        for (const p of res.patients) {
          for (const c of Array.isArray(p?.conditions) ? p.conditions : []) {
            const key = String(c).toUpperCase();
            counts[key] = (counts[key] || 0) + 1;
          }
        }
        setAssignedCounts(counts);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const dirtyEntries = useMemo(() => {
    return guidelines
      .map((g) => {
        const draft = drafts[g.condition];
        if (!draft) return null;
        const changes = countFieldChanges(draft, g);
        return changes > 0 ? { guideline: g, draft, changes } : null;
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }, [guidelines, drafts]);

  const activeGuideline =
    guidelines.find((g) => g.condition === selectedCondition) || guidelines[0];
  const activeDraft = activeGuideline
    ? drafts[activeGuideline.condition] || buildDraft(activeGuideline)
    : null;

  const updateDraft = (condition: string, patch: Partial<GuidelineDraft>) => {
    setDrafts((prev) => {
      const base =
        prev[condition] ||
        buildDraft(guidelines.find((g) => g.condition === condition));
      return { ...prev, [condition]: { ...base, ...patch } };
    });
  };

  const discardAll = () => {
    const reset: Record<string, GuidelineDraft> = {};
    for (const g of guidelines) {
      reset[g.condition] = buildDraft(g);
    }
    setDrafts(reset);
  };

  const saveAllDirty = async () => {
    if (dirtyEntries.length === 0 || saving) return;
    setSaving(true);
    try {
      for (const { guideline, draft } of dirtyEntries) {
        const avoidFoodsNote = draft.avoidEdited
          ? draft.avoidChips.join(", ")
          : typeof guideline.avoidFoodsNote === "string"
            ? guideline.avoidFoodsNote
            : "";
        await api(`/doctor/guidelines/${encodeURIComponent(guideline.condition)}`, {
          method: "PUT",
          body: JSON.stringify({
            maxSugarGPerMeal: Number(draft.maxSugarGPerMeal),
            maxSodiumMgPerDay: Number(draft.maxSodiumMgPerDay),
            maxCaloriesPerDay: Number(draft.maxCaloriesPerDay),
            minFiberGPerDay: Number(draft.minFiberGPerDay),
            allowedFoodsNote: draft.allowedFoodsNote,
            avoidFoodsNote,
            rulesList: draft.rulesList,
          }),
        });
      }
      const okMsg =
        dirtyEntries.length === 1
          ? "Guideline saved"
          : `${dirtyEntries.length} guidelines saved`;
      setSaveFeedback({ kind: "success", text: okMsg });
      notify(okMsg);
      refresh();
    } catch (error) {
      const errMsg = (error as Error).message || "Failed to save guidelines";
      setSaveFeedback({ kind: "error", text: errMsg });
      notify(errMsg);
    } finally {
      setSaving(false);
    }
  };

  const totalChanges = dirtyEntries.reduce((s, e) => s + e.changes, 0);
  const saveBarMessage =
    dirtyEntries.length === 1
      ? `${dirtyEntries[0].changes} unsaved ${dirtyEntries[0].changes === 1 ? "change" : "changes"} in ${formatConditionName(dirtyEntries[0].guideline.condition)}`
      : `${totalChanges} unsaved changes across ${dirtyEntries.length} protocols`;

  const activeAssignedCount = activeGuideline
    ? assignedCounts[String(activeGuideline.condition).toUpperCase()]
    : undefined;
  const activeDirtyCount = activeGuideline
    ? countFieldChanges(activeDraft!, activeGuideline)
    : 0;

  if (!data) {
    return (
      <div className="doc-page">
        <div
          className="space-y-4"
          role="status"
          aria-live="polite"
          data-testid="doctor-guidelines-skeleton"
        >
          <span className="sr-only">Loading care guidelines…</span>
          <div className="nx-skeleton-panel">
            <div className="nx-skeleton-block h-8 w-48" />
            <div className="nx-skeleton-block h-4 w-80 max-w-full" />
          </div>
          <div className="grid grid-cols-1 md:grid-cols-[240px_1fr] gap-4">
            <div className="nx-skeleton-panel">
              <div className="nx-skeleton-block h-10 w-full" />
              <div className="nx-skeleton-block h-10 w-full" />
              <div className="nx-skeleton-block h-10 w-full" />
            </div>
            <div className="nx-skeleton-panel">
              <div className="nx-skeleton-block h-6 w-44" />
              <div className="nx-skeleton-block h-24 w-full" />
              <div className="nx-skeleton-block h-24 w-full" />
            </div>
          </div>
        </div>
        <p className="disclaimer">{DISCLAIMER}</p>
      </div>
    );
  }

  if (data?.error) {
    return (
      <div className="doc-page">
        <div className="doc-surface" role="alert" data-testid="doctor-guidelines-error">
          <EmptyState
            icon={<AlertIcon size={22} />}
            title="Could not load care guidelines"
            description={String(data.error)}
            action={
              <button type="button" className="doc-btn-primary" onClick={refresh}>
                Retry
              </button>
            }
          />
        </div>
        <p className="disclaimer">{DISCLAIMER}</p>
      </div>
    );
  }

  return (
    <div className="doc-page relative">
      <DotGridBackground className="nx-dotgrid-layer" opacity={0.1} style={{ zIndex: 0 }} />
      <header className="doc-page-header relative z-[1]">
        <div>
          <BlurText
            as="h1"
            text="Care guidelines"
            className="doc-page-title font-['Fraunces','Crimson_Pro',Georgia,serif]"
          />
          <p className="doc-page-subtitle">
            Clinical limits that drive the nutrition assistant and diet plan safety checks
          </p>
        </div>
      </header>

      {saveFeedback && (
        <div
          className={`nx-inline-feedback ${saveFeedback.kind === "error" ? "is-error" : "is-success"} !mb-0`}
          role={saveFeedback.kind === "error" ? "alert" : "status"}
          data-testid="guidelines-feedback"
        >
          <span>{saveFeedback.text}</span>
          <button
            type="button"
            className="button subtle small"
            onClick={() => setSaveFeedback(null)}
          >
            Dismiss
          </button>
        </div>
      )}

      {guidelines.length > 0 && activeGuideline && activeDraft ? (
        <AnimatedContent direction="vertical" distance={8} duration={0.2}>
        <div className="doc-protocol-layout">
          <nav
            className="doc-condition-nav"
            aria-label="Clinical condition protocols"
          >
            {guidelines.map((g) => {
              const draft = drafts[g.condition];
              const isEdited = draft ? countFieldChanges(draft, g) > 0 : false;
              const isActive = g.condition === activeGuideline.condition;
              return (
                <button
                  key={g.condition}
                  type="button"
                  aria-current={isActive ? "true" : undefined}
                  className={`doc-condition-btn ${isActive ? "is-active" : ""}`}
                  onClick={() => setSelectedCondition(g.condition)}
                >
                  <span className="doc-condition-icon" aria-hidden="true">
                    <ConditionIcon condition={g.condition} size={17} />
                  </span>
                  <span className="doc-condition-name">
                    {formatConditionName(g.condition)}
                  </span>
                  {isEdited ? (
                    <Pill tone="amber">Edited</Pill>
                  ) : (
                    isActive && <Pill tone="mint">Saved</Pill>
                  )}
                </button>
              );
            })}
          </nav>

          <article
            className="doc-surface doc-protocol-panel"
            aria-label={`${formatConditionName(activeGuideline.condition)} protocol`}
          >
            <div className="doc-protocol-head">
              <div className="doc-protocol-title-group">
                <span className="doc-protocol-icon" aria-hidden="true">
                  <ConditionIcon condition={activeGuideline.condition} size={20} />
                </span>
                <div>
                  <h2>{formatConditionName(activeGuideline.condition)} protocol</h2>
                  {activeAssignedCount !== undefined && (
                    <p className="doc-protocol-meta">
                      Applies to {activeAssignedCount} assigned{" "}
                      {activeAssignedCount === 1 ? "patient" : "patients"}
                    </p>
                  )}
                </div>
              </div>
              <Pill tone={activeDirtyCount > 0 ? "amber" : "mint"}>
                {activeDirtyCount > 0 ? "Unsaved changes" : "Saved"}
              </Pill>
            </div>

            <div className="doc-sliders-grid">
              {(() => {
                const sugarBase = Number(activeGuideline.maxSugarGPerMeal ?? 10);
                const sugarCaution = Math.max(1, Math.round(sugarBase * 1.2));
                const sugarMax = Math.max(50, Math.ceil(Math.max(sugarBase, activeDraft.maxSugarGPerMeal) * 1.5));
                return (
                  <RangeSlider
                    label="Max sugar per meal"
                    value={activeDraft.maxSugarGPerMeal}
                    min={0}
                    max={sugarMax}
                    step={1}
                    unit="g"
                    safeMax={sugarBase}
                    cautionMax={sugarCaution}
                    baselineValue={sugarBase}
                    onChange={(val) =>
                      updateDraft(activeGuideline.condition, { maxSugarGPerMeal: val })
                    }
                  />
                );
              })()}

              {(() => {
                const sodiumBase = Number(activeGuideline.maxSodiumMgPerDay ?? 2000);
                const sodiumCaution = Math.round(sodiumBase * 1.2);
                const sodiumMax = Math.max(3500, Math.ceil(Math.max(sodiumBase, activeDraft.maxSodiumMgPerDay) * 1.4));
                return (
                  <RangeSlider
                    label="Max sodium per day"
                    value={activeDraft.maxSodiumMgPerDay}
                    min={500}
                    max={sodiumMax}
                    step={50}
                    unit="mg"
                    safeMax={sodiumBase}
                    cautionMax={sodiumCaution}
                    baselineValue={sodiumBase}
                    onChange={(val) =>
                      updateDraft(activeGuideline.condition, { maxSodiumMgPerDay: val })
                    }
                  />
                );
              })()}

              {(() => {
                const calBase = Number(activeGuideline.maxCaloriesPerDay ?? 2000);
                const calCaution = Math.round(calBase * 1.2);
                const calMax = Math.max(3500, Math.ceil(Math.max(calBase, activeDraft.maxCaloriesPerDay) * 1.4));
                return (
                  <RangeSlider
                    label="Daily calorie limit"
                    value={activeDraft.maxCaloriesPerDay}
                    min={1000}
                    max={calMax}
                    step={50}
                    unit="kcal"
                    safeMax={calBase}
                    cautionMax={calCaution}
                    baselineValue={calBase}
                    onChange={(val) =>
                      updateDraft(activeGuideline.condition, { maxCaloriesPerDay: val })
                    }
                  />
                );
              })()}

              {(() => {
                const fiberBase = Number(activeGuideline.minFiberGPerDay ?? 25);
                const fiberCaution = Math.round(fiberBase * 1.2);
                const fiberMax = Math.max(60, Math.ceil(Math.max(fiberBase, activeDraft.minFiberGPerDay) * 1.5));
                return (
                  <RangeSlider
                    label="Minimum fiber per day"
                    value={activeDraft.minFiberGPerDay}
                    min={5}
                    max={fiberMax}
                    step={1}
                    unit="g"
                    safeMax={fiberBase}
                    cautionMax={fiberCaution}
                    baselineValue={fiberBase}
                    onChange={(val) =>
                      updateDraft(activeGuideline.condition, { minFiberGPerDay: val })
                    }
                  />
                );
              })()}
            </div>

            <div className="doc-guidance-field">
              <label htmlFor={`guidance-note-${activeGuideline.condition}`}>
                Guidance note
              </label>
              <textarea
                id={`guidance-note-${activeGuideline.condition}`}
                rows={2}
                value={activeDraft.allowedFoodsNote}
                onChange={(e) =>
                  updateDraft(activeGuideline.condition, {
                    allowedFoodsNote: e.target.value,
                  })
                }
              />
            </div>

            <ChipEditor
              label="Foods to avoid"
              items={activeDraft.avoidChips}
              addLabel="Add food"
              placeholder="Add food or category…"
              onChange={(next) =>
                updateDraft(activeGuideline.condition, {
                  avoidChips: next,
                  avoidEdited: true,
                })
              }
            />

            <ChipEditor
              label={`Rules · ${activeDraft.rulesList.length}`}
              items={activeDraft.rulesList}
              addLabel="Add rule"
              placeholder="Add clinical rule…"
              onChange={(next) =>
                updateDraft(activeGuideline.condition, { rulesList: next })
              }
            />
          </article>
        </div>
        </AnimatedContent>
      ) : (
        <div className="doc-surface">
          <EmptyState
            icon={<BookIcon size={20} />}
            title="No care guidelines configured"
            description="Clinical condition guidelines will appear here once seeded."
          />
        </div>
      )}

      <FloatingSaveBar
        visible={dirtyEntries.length > 0}
        message={saveBarMessage}
        saving={saving}
        onDiscard={discardAll}
        onSave={() => void saveAllDirty()}
      />

      <p className="disclaimer">
        Changes apply to this shared demonstration guidance. {DISCLAIMER}
      </p>
    </div>
  );
}
