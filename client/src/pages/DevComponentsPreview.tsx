import React, { useState } from "react";
import { TrustBadge } from "../components/TrustBadge";
import { TagPill } from "../components/TagPill";
import { CareTeamNotice } from "../components/CareTeamNotice";
import { EmergencyCard } from "../components/EmergencyCard";

export function DevComponentsPreview() {
  const [lang, setLang] = useState<"en" | "hi" | "kn">("en");

  return (
    <div className="p-8 max-w-4xl mx-auto space-y-8 bg-slate-50 min-h-screen font-sans text-slate-800">
      <header className="border-b pb-4 flex justify-between items-center">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Assistant Presentational Components Preview
          </h1>
          <p className="text-sm text-slate-500">
            Dev-only catalog showcasing TrustBadge, TagPill, CareTeamNotice, and EmergencyCard.
          </p>
        </div>
        <div className="flex gap-2">
          {(["en", "hi", "kn"] as const).map((l) => (
            <button
              key={l}
              onClick={() => setLang(l)}
              className={`px-3 py-1 rounded text-xs font-bold uppercase transition-colors ${
                lang === l ? "bg-teal-700 text-white" : "bg-white border text-slate-700"
              }`}
            >
              {l}
            </button>
          ))}
        </div>
      </header>

      {/* 1. TrustBadge */}
      <section className="bg-white p-6 rounded-xl border shadow-sm space-y-4">
        <h2 className="text-lg font-bold border-b pb-2">1. TrustBadge (WCAG AA Compliant)</h2>
        <div className="space-y-3">
          <div className="flex items-center gap-4">
            <span className="w-40 text-xs font-mono text-slate-500">AI-generated:</span>
            <TrustBadge label="AI-generated" lang={lang} />
          </div>
          <div className="flex items-center gap-4">
            <span className="w-40 text-xs font-mono text-slate-500">Needs review:</span>
            <TrustBadge label="Needs review" lang={lang} />
          </div>
          <div className="flex items-center gap-4">
            <span className="w-40 text-xs font-mono text-slate-500">Doctor approved:</span>
            <TrustBadge label="Doctor approved" lang={lang} />
          </div>
          <div className="flex items-center gap-4">
            <span className="w-40 text-xs font-mono text-slate-500">Invalid / Null:</span>
            <span className="text-xs text-slate-400 italic">
              [Nothing rendered: <TrustBadge label="Doctor approved " /> <TrustBadge label="verified" /> <TrustBadge label={null} />]
            </span>
          </div>
        </div>
      </section>

      {/* 2. TagPill */}
      <section className="bg-white p-6 rounded-xl border shadow-sm space-y-4">
        <h2 className="text-lg font-bold border-b pb-2">2. TagPill (Neutral Gray, Strict Allowlists)</h2>
        <div className="space-y-3">
          <div className="flex items-center gap-4">
            <span className="w-40 text-xs font-mono text-slate-500">Offline guidance:</span>
            <TagPill tag="Offline guidance" lang={lang} />
          </div>
          <div className="flex items-center gap-4">
            <span className="w-40 text-xs font-mono text-slate-500">Safety guidance:</span>
            <TagPill tag="Safety guidance" lang={lang} />
          </div>
          <div className="flex items-center gap-4">
            <span className="w-40 text-xs font-mono text-slate-500">Invalid tag:</span>
            <span className="text-xs text-slate-400 italic">
              [Nothing rendered: <TagPill tag="AI" /> <TagPill tag="Verified" /> <TagPill tag={undefined} />]
            </span>
          </div>
        </div>
      </section>

      {/* 3. CareTeamNotice */}
      <section className="bg-white p-6 rounded-xl border shadow-sm space-y-4">
        <h2 className="text-lg font-bold border-b pb-2">3. CareTeamNotice (Server-Derived Variants)</h2>
        <div className="space-y-4">
          <div>
            <div className="text-xs font-mono text-slate-500 mb-1">
              (a) trustLabel="Needs review":
            </div>
            <CareTeamNotice trustLabel="Needs review" lang={lang} />
          </div>
          <div>
            <div className="text-xs font-mono text-slate-500 mb-1">
              (b) trustLabel=null, requiresDoctorReview=true:
            </div>
            <CareTeamNotice trustLabel={null} requiresDoctorReview={true} lang={lang} />
          </div>
          <div>
            <div className="text-xs font-mono text-slate-500 mb-1">
              (c) offlineGuidance=true, aiConsentOff=true:
            </div>
            <CareTeamNotice offlineGuidance={true} aiConsentOff={true} lang={lang} />
          </div>
        </div>
      </section>

      {/* 4. EmergencyCard */}
      <section className="bg-white p-6 rounded-xl border shadow-sm space-y-4">
        <h2 className="text-lg font-bold border-b pb-2">4. EmergencyCard (High Contrast, Reply-Extracted Links)</h2>
        <div className="space-y-6">
          <div>
            <div className="text-xs font-mono text-slate-500 mb-1">
              Multiple short codes (112 and 108):
            </div>
            <EmergencyCard
              reply="This appears to be an acute medical emergency. Please call 112 or 108 immediately for urgent medical care."
              lang={lang}
            />
          </div>
          <div>
            <div className="text-xs font-mono text-slate-500 mb-1">
              National helplines (14416, 1800-891-4416, +91 9999 666 555, 112):
            </div>
            <EmergencyCard
              reply="Please connect immediately with India's free, 24/7 mental health crisis service Tele-MANAS (14416 or toll-free 1800-891-4416) or the Vandrevala Foundation (+91 9999 666 555). In immediate danger, call 112."
              lang={lang}
            />
          </div>
          <div>
            <div className="text-xs font-mono text-slate-500 mb-1">
              Severe Hypoglycemia (Nutrition grams & minutes ignored, only 112 extracted):
            </div>
            <EmergencyCard
              reply="Severe hypoglycemia warning: If unconscious, do not give anything by mouth; call 112 immediately. If awake, give 15 grams fast-acting sugar (3-4 teaspoons) and recheck in 15 minutes."
              lang={lang}
            />
          </div>
          <div>
            <div className="text-xs font-mono text-slate-500 mb-1">
              Emergency with no phone numbers in reply (0 tel: links):
            </div>
            <EmergencyCard
              reply="Please go to the nearest hospital emergency department or trauma center without delay."
              lang={lang}
            />
          </div>
        </div>
      </section>
    </div>
  );
}
