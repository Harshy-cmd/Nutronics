import { Link } from "react-router-dom";
import { LANDING_FOOTER } from "./landingData";

export function LandingFooter() {
  return (
    <footer className="nx-l-container">
      <div className="nx-l-footer-inner">
        <div className="nx-l-footer-disclaimer">{LANDING_FOOTER.disclaimer}</div>
        <nav className="nx-l-footer-links" aria-label="Portal sign-in links">
          {LANDING_FOOTER.links.map((link) => (
            <Link key={link.to} to={link.to}>
              {link.label}
            </Link>
          ))}
        </nav>
      </div>
    </footer>
  );
}
