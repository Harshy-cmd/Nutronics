import React from "react";
import { Plus, Trash2, CheckCircle2, AlertTriangle } from "lucide-react";
import type { ExtractedKeyValue } from "./types";

export function ExtractedValuesEditor({
  values,
  onChange,
  notice,
  loading,
}: {
  values: ExtractedKeyValue[];
  onChange: (next: ExtractedKeyValue[]) => void;
  notice?: string | null;
  loading?: boolean;
}) {
  const updateRow = (idx: number, patch: Partial<ExtractedKeyValue>) => {
    onChange(values.map((v, i) => (i === idx ? { ...v, ...patch } : v)));
  };

  const addRow = () => {
    onChange([
      ...values,
      { name: "", value: "", unit: "", status: "unknown", verified: true },
    ]);
  };

  const removeRow = (idx: number) => {
    onChange(values.filter((_, i) => i !== idx));
  };

  return (
    <div
      className="bg-[var(--nx-surface-subtle)] border border-[var(--nx-border)] rounded-xl p-3 space-y-2.5"
      data-testid="extracted-values-editor"
    >
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          <span className="text-xs font-bold text-slate-700">Key lab values</span>
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200">
            <AlertTriangle size={11} aria-hidden="true" />
            {notice || "Extracted, please verify"}
          </span>
        </div>
        <button
          type="button"
          onClick={addRow}
          className="text-xs font-semibold text-[var(--nx-accent)] inline-flex items-center gap-1 hover:underline min-h-[44px] px-2"
        >
          <Plus size={13} aria-hidden="true" />
          Add value
        </button>
      </div>

      {loading && (
        <p className="text-xs text-slate-500 m-0">
          Checking document for candidate lab values…
        </p>
      )}

      {!loading && values.length === 0 && (
        <p className="text-xs text-slate-500 m-0">
          No candidate values detected automatically. You can add key numbers manually or save without them.
        </p>
      )}

      {values.length > 0 && (
        <div className="space-y-2">
          {values.map((item, idx) => (
            <div
              key={idx}
              className="grid grid-cols-2 sm:grid-cols-[1.2fr_.8fr_.7fr_auto_auto] gap-1.5 items-center"
            >
              <input
                type="text"
                aria-label={`Test name ${idx + 1}`}
                placeholder="Test (e.g. HbA1c)"
                value={item.name}
                onChange={(e) => updateRow(idx, { name: e.target.value })}
                className="col-span-2 sm:col-span-1 px-2.5 py-2 rounded-lg border border-slate-200 bg-white text-xs text-slate-800 min-h-[40px]"
              />
              <input
                type="text"
                aria-label={`Test value ${idx + 1}`}
                placeholder="Value"
                value={item.value}
                onChange={(e) => updateRow(idx, { value: e.target.value })}
                className="px-2.5 py-2 rounded-lg border border-slate-200 bg-white text-xs text-slate-800 min-h-[40px]"
              />
              <input
                type="text"
                aria-label={`Unit ${idx + 1}`}
                placeholder="Unit"
                value={item.unit || ""}
                onChange={(e) => updateRow(idx, { unit: e.target.value })}
                className="px-2.5 py-2 rounded-lg border border-slate-200 bg-white text-xs text-slate-800 min-h-[40px]"
              />
              <button
                type="button"
                onClick={() => updateRow(idx, { verified: !item.verified })}
                aria-label={item.verified ? "Mark unverified" : "Confirm value"}
                title={item.verified ? "Confirmed" : "Click to confirm"}
                className={`p-2 rounded-lg border min-w-[44px] min-h-[44px] flex items-center justify-center ${
                  item.verified
                    ? "bg-[var(--nx-accent-soft)] border-[var(--nx-accent-border)] text-[var(--nx-accent)]"
                    : "bg-white border-slate-200 text-slate-400"
                }`}
              >
                <CheckCircle2 size={15} aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => removeRow(idx)}
                aria-label={`Remove row ${idx + 1}`}
                className="p-2 rounded-lg text-slate-400 hover:text-red-600 min-w-[44px] min-h-[44px] flex items-center justify-center"
              >
                <Trash2 size={15} aria-hidden="true" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
