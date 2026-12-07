import { LANDING_HOW_IT_WORKS } from "./landingData";

export function LandingHowItWorks() {
  return (
    <section id="how" className="nx-l-how nx-l-maroon" aria-labelledby="nx-how-heading">
      <div className="nx-l-container nx-l-how-grid">
        <div>
          <div className="nx-l-eye">{LANDING_HOW_IT_WORKS.eyebrow}</div>
          <h2 id="nx-how-heading" className="nx-l-s nx-l-h2">
            {LANDING_HOW_IT_WORKS.headingBefore}
            <em>{LANDING_HOW_IT_WORKS.headingEm}</em>
          </h2>
          <p className="nx-l-maroon-p">{LANDING_HOW_IT_WORKS.description}</p>
        </div>

        <div className="nx-l-timeline">
          {LANDING_HOW_IT_WORKS.steps.map((step) => (
            <div key={step.num} className="nx-l-card nx-l-step-card">
              <div className="nx-l-step-head">
                <span className="nx-l-step-num">{step.num}</span>
                <h3 className="nx-l-step-title">{step.title}</h3>
              </div>
              <p className="nx-l-step-desc">{step.description}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
