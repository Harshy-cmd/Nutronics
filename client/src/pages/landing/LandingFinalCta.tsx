import { Link } from "react-router-dom";
import { LANDING_FINAL_CTA } from "./landingData";

export function LandingFinalCta() {
  return (
    <section className="nx-l-container nx-l-final-cta-wrap" aria-labelledby="nx-cta-heading">
      <div className="nx-l-final-cta nx-l-maroon">
        <h2 id="nx-cta-heading" className="nx-l-s nx-l-final-cta-h2">
          {LANDING_FINAL_CTA.headingBefore}
          <em>{LANDING_FINAL_CTA.headingEm}</em>
        </h2>
        <p className="nx-l-final-cta-p">{LANDING_FINAL_CTA.description}</p>
        <div className="nx-l-btn-row">
          <Link to={LANDING_FINAL_CTA.primaryCta.to} className="nx-l-btn nx-l-btn-cream">
            {LANDING_FINAL_CTA.primaryCta.label}
          </Link>
          <Link to={LANDING_FINAL_CTA.secondaryCta.to} className="nx-l-btn nx-l-btn-ghost">
            {LANDING_FINAL_CTA.secondaryCta.label}
          </Link>
        </div>
      </div>
    </section>
  );
}
