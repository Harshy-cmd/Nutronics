import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { LANDING_FAQ } from "./landingData";

export function LandingFaq() {
  const [openIndex, setOpenIndex] = useState<number>(LANDING_FAQ.defaultOpenIndex);

  return (
    <section id="faq" className="nx-l-container nx-l-faq" aria-labelledby="nx-faq-heading">
      <div>
        <div className="nx-l-eye">{LANDING_FAQ.eyebrow}</div>
        <h2 id="nx-faq-heading" className="nx-l-s nx-l-h2">
          {LANDING_FAQ.headingBefore}
          <em>{LANDING_FAQ.headingEm}</em>
        </h2>
      </div>

      <div>
        {LANDING_FAQ.items.map((item, idx) => {
          const isOpen = openIndex === idx;
          const panelId = `nx-faq-panel-${item.num}`;
          return (
            <div key={item.num} className="nx-l-faq-item">
              <button
                type="button"
                className={`nx-l-faq-trigger ${isOpen ? "is-open" : ""}`}
                aria-expanded={isOpen}
                aria-controls={panelId}
                onClick={() => setOpenIndex(isOpen ? -1 : idx)}
              >
                <span>
                  {item.num} {item.question}
                </span>
                <ChevronDown
                  size={18}
                  aria-hidden="true"
                  style={{
                    flexShrink: 0,
                    transform: isOpen ? "rotate(180deg)" : "rotate(0deg)",
                    transition: "transform 0.2s ease",
                  }}
                />
              </button>
              {isOpen && (
                <p id={panelId} className="nx-l-faq-ans">
                  {item.answer}
                </p>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
