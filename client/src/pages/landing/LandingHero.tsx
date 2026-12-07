import { useState } from "react";
import { Link } from "react-router-dom";
import { LANDING_HERO, LANDING_PREVIEW, type PreviewTabId } from "./landingData";

interface LandingHeroProps {
  demoLoading: string | null;
  onDemoLogin: (email: string, redirect: string) => void;
}

export function LandingHero({ demoLoading, onDemoLogin }: LandingHeroProps) {
  const [activeTab, setActiveTab] = useState<PreviewTabId>("day");
  const [lunchEaten, setLunchEaten] = useState(false);

  const eatenKcal = LANDING_PREVIEW.baseKcal + (lunchEaten ? LANDING_PREVIEW.meals[1].kcal : 0);
  const progressPct = lunchEaten
    ? Math.min(100, (eatenKcal / LANDING_PREVIEW.targetKcal) * 100)
    : 46;

  return (
    <section className="nx-l-container nx-l-hero" aria-labelledby="nx-hero-heading">
      <div>
        <div className="nx-l-eye">{LANDING_HERO.eyebrow}</div>
        <h1 id="nx-hero-heading" className="nx-l-s nx-l-hero-h1">
          {LANDING_HERO.headlineBefore}
          <em>{LANDING_HERO.headlineEm}</em>
          {LANDING_HERO.headlineAfter}
        </h1>
        <p className="nx-l-mut nx-l-hero-p">{LANDING_HERO.description}</p>

        <div className="nx-l-btn-row">
          <Link to={LANDING_HERO.primaryCta.to} className="nx-l-btn nx-l-btn-primary">
            {LANDING_HERO.primaryCta.label}
          </Link>
          <Link to={LANDING_HERO.secondaryCta.to} className="nx-l-btn nx-l-btn-ghost">
            {LANDING_HERO.secondaryCta.label}
          </Link>
        </div>

        <div className="nx-l-trust-row">
          {LANDING_HERO.trustItems.map((item) => (
            <span key={item}>{item}</span>
          ))}
        </div>

        <div className="nx-l-demo-row">
          <span className="nx-l-demo-label">{LANDING_HERO.demoLabel}</span>
          {LANDING_HERO.demos.map((demo) => (
            <button
              key={demo.key}
              type="button"
              className="nx-l-chip"
              disabled={demoLoading !== null}
              onClick={() => onDemoLogin(demo.email, demo.redirect)}
            >
              {demoLoading === demo.email ? "Signing in..." : demo.label}
            </button>
          ))}
        </div>
      </div>

      <div className="nx-l-card nx-l-preview-card" aria-label="Interactive patient portal preview">
        <div className="nx-l-preview-head">
          <div>
            <div className="nx-l-preview-live">{LANDING_PREVIEW.liveLabel}</div>
            <div className="nx-l-preview-patient">
              {LANDING_PREVIEW.patientName} ·{" "}
              <span className="nx-l-mut">{LANDING_PREVIEW.patientContext}</span>
            </div>
          </div>
          <span className="nx-l-chip nx-l-chip-coral">{LANDING_PREVIEW.sosBadge}</span>
        </div>

        <div className="nx-l-preview-tabs" role="tablist" aria-label="Preview views">
          {LANDING_PREVIEW.tabs.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                className={`nx-l-chip nx-l-preview-tab ${isActive ? "is-active" : ""}`}
                onClick={() => setActiveTab(tab.id)}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {activeTab === "day" && (
          <div>
            <div className="nx-l-preview-kicker">{LANDING_PREVIEW.caloriesLabel}</div>
            <div className="nx-l-preview-kcal">
              {eatenKcal.toLocaleString("en-US")}
              <span className="nx-l-preview-kcal-sub">
                {" "}
                / {LANDING_PREVIEW.targetKcal.toLocaleString("en-US")} kcal
              </span>
            </div>
            <div
              className="nx-l-progress-track"
              role="progressbar"
              aria-valuenow={eatenKcal}
              aria-valuemin={0}
              aria-valuemax={LANDING_PREVIEW.targetKcal}
              aria-label="Daily calorie progress"
            >
              <div className="nx-l-progress-fill" style={{ width: `${progressPct}%` }} />
            </div>

            <div>
              {LANDING_PREVIEW.meals.map((meal) => {
                const isInteractive = meal.id === "lunch";
                const eaten = meal.defaultEaten || (isInteractive && lunchEaten);
                return (
                  <div key={meal.id} className="nx-l-meal-row">
                    <div>
                      <div className="nx-l-meal-time">{meal.time}</div>
                      <div className="nx-l-meal-title">{meal.title}</div>
                      <div className="nx-l-meal-meta">{meal.meta}</div>
                    </div>
                    {isInteractive ? (
                      <button
                        type="button"
                        className={`nx-l-chip nx-l-eaten-btn ${eaten ? "nx-l-chip-green" : ""}`}
                        aria-pressed={eaten}
                        onClick={() => setLunchEaten((prev) => !prev)}
                      >
                        {eaten ? "Eaten" : "Mark eaten"}
                      </button>
                    ) : (
                      <span className="nx-l-chip nx-l-chip-green">Eaten</span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {activeTab === "reminders" && (
          <div>
            <div className="nx-l-preview-kicker">{LANDING_PREVIEW.remindersLabel}</div>
            <div className="nx-l-preview-kcal">
              {LANDING_PREVIEW.remindersSummary}
              <span className="nx-l-preview-kcal-sub"> {LANDING_PREVIEW.remindersTarget}</span>
            </div>
            <div className="nx-l-progress-track">
              <div className="nx-l-progress-fill" style={{ width: "62.5%" }} />
            </div>
            <div>
              {LANDING_PREVIEW.reminders.map((item) => (
                <div key={item.id} className="nx-l-meal-row">
                  <div>
                    <div className="nx-l-meal-time">{item.time}</div>
                    <div className="nx-l-meal-title">{item.title}</div>
                    <div className="nx-l-meal-meta">{item.meta}</div>
                  </div>
                  <span className={`nx-l-chip ${item.done ? "nx-l-chip-green" : "nx-l-chip-gold"}`}>
                    {item.status}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {activeTab === "ai" && (
          <div>
            <div className="nx-l-preview-kicker">{LANDING_PREVIEW.aiLabel}</div>
            <div className="nx-l-preview-kcal" style={{ fontSize: 30, marginBottom: 18 }}>
              {LANDING_PREVIEW.aiSummary}
            </div>
            <div>
              {LANDING_PREVIEW.aiItems.map((item) => (
                <div key={item.id} className="nx-l-meal-row">
                  <div>
                    <div className="nx-l-meal-time">{item.tag}</div>
                    <div className="nx-l-meal-title">{item.title}</div>
                    <div className="nx-l-meal-meta">{item.meta}</div>
                  </div>
                  <span
                    className={`nx-l-chip ${item.tone === "green" ? "nx-l-chip-green" : "nx-l-chip-gold"}`}
                  >
                    {item.status}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="nx-l-preview-footer">
          {LANDING_PREVIEW.footerChips.map((chip) => (
            <span key={chip} className="nx-l-chip">
              {chip}
            </span>
          ))}
        </div>
      </div>
    </section>
  );
}
