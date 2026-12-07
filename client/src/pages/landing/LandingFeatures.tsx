import { LANDING_FEATURES } from "./landingData";

export function LandingFeatures() {
  const { featuredCard, sideCards, bottomCards } = LANDING_FEATURES;

  return (
    <section id="features" className="nx-l-container nx-l-features" aria-labelledby="nx-features-heading">
      <div className="nx-l-features-head">
        <div>
          <div className="nx-l-eye">{LANDING_FEATURES.eyebrow}</div>
          <h2 id="nx-features-heading" className="nx-l-s nx-l-h2">
            {LANDING_FEATURES.headingBefore}
            <em>{LANDING_FEATURES.headingEm}</em>
          </h2>
        </div>
        <p className="nx-l-mut" style={{ margin: 0 }}>
          {LANDING_FEATURES.subtitle}
        </p>
      </div>

      <div className="nx-l-bento-1">
        <div className="nx-l-card nx-l-bento-large">
          <div>
            <h3 className="nx-l-s">{featuredCard.title}</h3>
            <p className="nx-l-mut">{featuredCard.description}</p>
            <div className="nx-l-bento-chips">
              {featuredCard.chips.map((chip) => (
                <span key={chip} className="nx-l-chip">
                  {chip}
                </span>
              ))}
            </div>
          </div>

          <div className="nx-l-heatmap" aria-hidden="true">
            {featuredCard.heatmapCells.map((tone, idx) => (
              <div
                key={idx}
                className={`nx-l-heat-cell ${tone === "coral" ? "is-coral" : ""}`}
              />
            ))}
          </div>
        </div>

        {sideCards.map((card) => (
          <div key={card.title} className="nx-l-card">
            <h3 className="nx-l-s nx-l-bento-small-title">{card.title}</h3>
            <p className="nx-l-mut nx-l-bento-small-desc">{card.description}</p>
          </div>
        ))}
      </div>

      <div className="nx-l-bento-2">
        {bottomCards.map((card) => (
          <div key={card.title} className="nx-l-card">
            <h3 className="nx-l-s nx-l-bento-small-title">{card.title}</h3>
            <p className="nx-l-mut nx-l-bento-small-desc">{card.description}</p>
          </div>
        ))}
      </div>
    </section>
  );
}
