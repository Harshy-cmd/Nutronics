import { Link } from "react-router-dom";
import { LANDING_WORKSPACES } from "./landingData";

export function LandingWorkspaces() {
  return (
    <section id="roles" className="nx-l-container nx-l-workspaces" aria-labelledby="nx-roles-heading">
      <div className="nx-l-eye is-centered">{LANDING_WORKSPACES.eyebrow}</div>
      <h2 id="nx-roles-heading" className="nx-l-s nx-l-h2 nx-l-workspaces-h2">
        {LANDING_WORKSPACES.headingBefore}
        <em>{LANDING_WORKSPACES.headingEm}</em>
      </h2>

      <div className="nx-l-workspaces-grid">
        {LANDING_WORKSPACES.cards.map((card) => (
          <div
            key={card.id}
            className={`nx-l-card nx-l-ws-card ${card.highlighted ? "is-highlighted nx-l-maroon" : ""}`}
          >
            <div>
              <div className="nx-l-eye nx-l-ws-eyebrow">{card.eyebrow}</div>
              <h3 className="nx-l-s nx-l-ws-title">{card.title}</h3>
              <ul className="nx-l-ws-list">
                {card.features.map((feat) => (
                  <li key={feat}>✓ {feat}</li>
                ))}
              </ul>
            </div>

            <Link
              to={card.to}
              className={`nx-l-btn nx-l-ws-btn ${card.highlighted ? "nx-l-btn-cream" : "nx-l-btn-ghost"}`}
            >
              {card.ctaLabel}
            </Link>
          </div>
        ))}
      </div>
    </section>
  );
}
