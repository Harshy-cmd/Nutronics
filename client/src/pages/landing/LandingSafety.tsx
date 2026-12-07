import { LANDING_SAFETY } from "./landingData";

export function LandingSafety() {
  const { notice } = LANDING_SAFETY;

  return (
    <section id="safety" className="nx-l-container nx-l-safety" aria-labelledby="nx-safety-heading">
      <div>
        <div className="nx-l-eye">{LANDING_SAFETY.eyebrow}</div>
        <h2 id="nx-safety-heading" className="nx-l-s nx-l-h2">
          {LANDING_SAFETY.headingBefore}
          <em>{LANDING_SAFETY.headingEm}</em>
        </h2>
        <p className="nx-l-mut nx-l-safety-p">{LANDING_SAFETY.description}</p>
        <div className="nx-l-safety-chips">
          {LANDING_SAFETY.chips.map((chip) => (
            <span key={chip} className="nx-l-chip">
              {chip}
            </span>
          ))}
        </div>
      </div>

      <div className="nx-l-card nx-l-safety-card">
        <div className="nx-l-eye nx-l-notice-eye">{notice.eyebrow}</div>
        <h3 className="nx-l-s nx-l-notice-title">{notice.title}</h3>
        <p className="nx-l-mut nx-l-notice-body">{notice.body}</p>
        <p className="nx-l-notice-emergency">{notice.emergencyLine}</p>
      </div>
    </section>
  );
}
