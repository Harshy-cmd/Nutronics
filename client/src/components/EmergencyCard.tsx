import React from "react";
import { AlertTriangle, Phone } from "lucide-react";
import { getAssistantStrings } from "../i18n/assistantStrings";

export interface HelplineLink {
  raw: string;
  tel: string;
}

/**
 * Strict pattern for identifying emergency helpline numbers in reply text.
 * Matches:
 *  - Standard emergency short codes: 112, 108, 104, 102, 100, 101, 1075, 1091, 1098, 14416, 911, 999
 *  - Indian toll-free / helpline formats: 1800-xxx-xxxx, 1800 xxx xxxx
 *  - Standard 10-digit phone numbers with optional +91 country code and optional separators
 *
 * Rejects numbers followed by measurement units (grams, mg, kcal, minutes, hours, etc.)
 * and rejects fractional quantities (e.g. 1/2).
 * Does NOT hardcode hotline numbers.
 */
export function extractHelplineNumbers(text: string): HelplineLink[] {
  if (!text || typeof text !== "string") return [];

  // Match:
  // 1) Toll-free 1800: (e.g., 1800-891-4416 or 1800 891 4416)
  // 2) Phone/mobile with optional +91: (e.g., +91 9999 666 555)
  // 3) Recognized national/international emergency short codes: 112, 108, 104, 102, 100, 101, 1075, 1091, 1098, 14416, 911, 999
  const pattern = /(?:(?:\+91[\s-]?)?1800[\s-]?\d{3}[\s-]?\d{3,4}|(?:\+91[\s-]?)?[6-9]\d{1,4}[\s-]?\d{3,4}[\s-]?\d{3,4}|\b(?:112|108|104|102|100|101|1075|1091|1098|14416|911|999)\b)(?!\s*(?:g\b|gm\b|gms\b|gram|grams|mg\b|kg\b|kcal\b|cal\b|ml\b|l\b|oz\b|cup|cups|spoon|spoons|tsp|tbsp|teaspoon|teaspoons|min\b|mins\b|minute|minutes|sec\b|secs\b|second|seconds|hr\b|hrs\b|hour|hours|day|days|week|weeks|month|months|year|years|%|percent|चम्मच|चीनी|ग्राम|ಕ್ಯಾಲೊರಿ|ಗ್ರಾಂ|ತಿಂಗಳು|ವರ್ಷ))/gi;

  const matches = text.match(pattern);
  if (!matches) return [];

  const seen = new Set<string>();
  const results: HelplineLink[] = [];

  for (const raw of matches) {
    const trimmed = raw.trim();
    const hasPlus = trimmed.startsWith("+");
    const digitsOnly = trimmed.replace(/\D/g, "");
    const tel = hasPlus ? `+${digitsOnly}` : digitsOnly;

    if (digitsOnly.length >= 3 && !seen.has(tel)) {
      seen.add(tel);
      results.push({ raw: trimmed, tel });
    }
  }

  return results;
}

export interface EmergencyCardProps {
  reply: string;
  className?: string;
  lang?: string;
}

/**
 * EmergencyCard renders urgent clinical or safety guidance with high visual contrast.
 * Server reply text is rendered strictly as plain text (no HTML injection).
 * Builds tel: links ONLY from numbers present in the reply; does NOT hardcode hotline numbers.
 * Meets WCAG AA/AAA contrast guidelines.
 */
export function EmergencyCard({ reply, className = "", lang }: EmergencyCardProps) {
  const strings = getAssistantStrings(lang);
  const helplines = extractHelplineNumbers(reply);

  return (
    <section
      role="alert"
      aria-label={strings.emergencyTitle}
      className={`emergency-card rounded-xl p-4 my-3 border-2 shadow-sm ${className}`.trim()}
      style={{
        backgroundColor: "#fef2f2",
        borderColor: "#b91c1c",
        color: "#450a0a",
      }}
      data-testid="emergency-card"
    >
      <div className="flex items-center gap-2 mb-2">
        <AlertTriangle size={20} className="text-red-700 flex-shrink-0" aria-hidden="true" style={{ color: "#b91c1c" }} />
        <div>
          <h3 className="text-sm font-bold m-0" style={{ color: "#7f1d1d" }}>
            {strings.emergencyTitle}
          </h3>
          <p className="text-xs m-0" style={{ color: "#991b1b" }}>
            {strings.emergencySubtitle}
          </p>
        </div>
      </div>

      <div
        className="emergency-card-text text-xs leading-relaxed whitespace-pre-line mt-2 font-normal"
        style={{ color: "#450a0a" }}
        data-testid="emergency-card-body"
      >
        {reply}
      </div>

      {helplines.length > 0 && (
        <div
          className="emergency-actions flex flex-wrap gap-2 mt-3 pt-3 border-t"
          style={{ borderColor: "#fecaca" }}
          data-testid="emergency-actions"
        >
          {helplines.map((num) => (
            <a
              key={num.tel}
              href={`tel:${num.tel}`}
              className="emergency-tel-link inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold text-white transition-colors shadow-sm focus:outline-none focus:ring-2 focus:ring-red-600 focus:ring-offset-2"
              style={{
                backgroundColor: "#b91c1c",
                color: "#ffffff",
              }}
              aria-label={`${strings.emergencyCallAction} ${num.raw}`}
              data-testid={`emergency-tel-link-${num.tel.replace(/\+/g, "plus")}`}
            >
              <Phone size={13} aria-hidden="true" />
              <span>
                {strings.emergencyCallAction} {num.raw}
              </span>
            </a>
          ))}
        </div>
      )}
    </section>
  );
}
