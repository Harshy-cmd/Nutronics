import { useState, type MouseEvent } from "react";
import { Link } from "react-router-dom";
import { Menu, X } from "lucide-react";
import { LANDING_NAV } from "./landingData";

export function LandingNavbar() {
  const [menuOpen, setMenuOpen] = useState(false);

  const handleAnchorClick = (event: MouseEvent<HTMLAnchorElement>, href: string) => {
    const id = href.replace(/^#/, "");
    const target = document.getElementById(id);
    if (target) {
      event.preventDefault();
      target.scrollIntoView({ behavior: "smooth", block: "start" });
    }
    setMenuOpen(false);
  };

  return (
    <header className="nx-l-header">
      <div className="nx-l-container nx-l-navbar">
        <Link to="/" className="nx-l-brand" aria-label={LANDING_NAV.brandName}>
          <span className="nx-l-brand-circle" aria-hidden="true">
            N
          </span>
          <span className="nx-l-brand-text">{LANDING_NAV.brandName}</span>
        </Link>

        <nav className="nx-l-nav-links" aria-label="Primary navigation">
          {LANDING_NAV.links.map((item) => (
            <a
              key={item.href}
              href={item.href}
              className="nx-l-nav-link"
              onClick={(event) => handleAnchorClick(event, item.href)}
            >
              {item.label}
            </a>
          ))}
        </nav>

        <div className="nx-l-nav-actions">
          <Link to={LANDING_NAV.signInTo} className="nx-l-nav-link">
            {LANDING_NAV.signInLabel}
          </Link>
          <Link to={LANDING_NAV.getStartedTo} className="nx-l-btn nx-l-btn-primary nx-l-nav-cta">
            {LANDING_NAV.getStartedLabel}
          </Link>
        </div>

        <button
          type="button"
          className="nx-l-menu-btn"
          aria-expanded={menuOpen}
          aria-controls="nx-l-mobile-nav"
          aria-label={menuOpen ? "Close navigation menu" : "Open navigation menu"}
          onClick={() => setMenuOpen((prev) => !prev)}
        >
          {menuOpen ? <X size={18} aria-hidden="true" /> : <Menu size={18} aria-hidden="true" />}
        </button>
      </div>

      <nav
        id="nx-l-mobile-nav"
        aria-label="Mobile navigation"
        className={`nx-l-mobile-menu ${menuOpen ? "is-open" : ""}`}
      >
        {LANDING_NAV.links.map((item) => (
          <a
            key={item.href}
            href={item.href}
            className="nx-l-nav-link"
            onClick={(event) => handleAnchorClick(event, item.href)}
          >
            {item.label}
          </a>
        ))}
        <div className="nx-l-mobile-actions">
          <Link to={LANDING_NAV.signInTo} className="nx-l-nav-link" onClick={() => setMenuOpen(false)}>
            {LANDING_NAV.signInLabel}
          </Link>
          <Link
            to={LANDING_NAV.getStartedTo}
            className="nx-l-btn nx-l-btn-primary nx-l-nav-cta"
            onClick={() => setMenuOpen(false)}
          >
            {LANDING_NAV.getStartedLabel}
          </Link>
        </div>
      </nav>
    </header>
  );
}
