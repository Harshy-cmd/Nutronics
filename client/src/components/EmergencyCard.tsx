import React from "react";
import { AlertTriangle, Phone } from "lucide-react";
import { getAssistantStrings } from "../i18n/assistantStrings";

export interface HelplineLink {
  raw: string;
  tel: string;
}

/**
 * Normalizes Devanagari (०-९) and Kannada (೦-೯) digits to standard ASCII (0-9).
 */
export function toAsciiDigits(str: string): string {
  if (!str) return "";
  return str
    .replace(/[\u0966-\u096F]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 0x0966 + 48))
    .replace(/[\u0CE6-\u0CEF]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 0x0CE6 + 48));
}

/**
 * Strict pattern for identifying emergency helpline numbers in reply text.
 * Matches:
 *  - Standard emergency short codes in ASCII, Devanagari (११२/१०८/...), or Kannada (೧೧೨/೧೦೮/...)
 *  - Indian toll-free / helpline formats: 1800-xxx-xxxx, 1800 xxx xxxx, Devanagari/Kannada digits
 *  - Standard 10-digit phone numbers with optional +91 country code and optional separators
 *
 * Rejects numbers followed by measurement units (grams, mg, kcal, minutes, hours, etc.)
 * and rejects fractional quantities (e.g. 1/2).
 * Does NOT hardcode hotline numbers.
 */
export function extractHelplineNumbers(text: string): HelplineLink[] {
  if (!text || typeof text !== "string") return [];

  // Match:
  // 1) Toll-free 1800: (e.g., 1800-891-4416, १८००, or ೧೮೦೦)
  // 2) Phone/mobile with optional +91 / +९१ / +೯೧
  // 3) Recognized national/international emergency short codes in ASCII, Devanagari, or Kannada scripts
  const pattern = /(?:(?:\+(?:91|९१|೯೧)[\s-]?)?(?:1800|१८००|೧೮೦೦)[\s-]?[0-9\u0966-\u096F\u0CE6-\u0CEF]{3}[\s-]?[0-9\u0966-\u096F\u0CE6-\u0CEF]{3,4}|(?:\+(?:91|९१|೯೧)[\s-]?)?[6-9\u096C-\u096F\u0CEC-\u0CEF][0-9\u0966-\u096F\u0CE6-\u0CEF]{1,4}[\s-]?[0-9\u0966-\u096F\u0CE6-\u0CEF]{3,4}[\s-]?[0-9\u0966-\u096F\u0CE6-\u0CEF]{3,4}|\b(?:112|108|104|102|100|101|1075|1091|1098|14416|911|999)\b|(?:११२|१०८|१०४|१०२|१००|१०१|१०७५|१०९१|१०९८|१४४१६|९११|९९९)|(?:೧೧೨|೧೦೮|೧೦೪|೧೦೨|೧೦೦|೧೦೧|೧೦೭೫|೧೦೯೧|೧೦೯೮|೧೪೪೧೬|೯೧೧|೯೯೯))(?!\s*(?:g\b|gm\b|gms\b|gram|grams|mg\b|kg\b|kcal\b|cal\b|ml\b|l\b|oz\b|cup|cups|spoon|spoons|tsp|tbsp|teaspoon|teaspoons|min\b|mins\b|minute|minutes|sec\b|secs\b|second|seconds|hr\b|hrs\b|hour|hours|day|days|week|weeks|month|months|year|years|%|percent|चम्मच|चीनी|ग्राम|ಕ್ಯಾಲೊರಿ|ಗ್ರಾಂ|ತಿಂಗಳು|ವರ್ಷ))/gi;

  const matches = text.match(pattern);
  if (!matches) return [];

  const seen = new Set<string>();
  const results: HelplineLink[] = [];

  for (const raw of matches) {
    const trimmed = raw.trim();
    const ascii = toAsciiDigits(trimmed);
    const hasPlus = ascii.startsWith("+");
    const digitsOnly = ascii.replace(/\D/g, "");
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
        backgroundColor: "var(--nx-sos-soft)",
        borderColor: "var(--nx-sos)",
        color: "var(--nx-ink)",
      }}
      data-testid="emergency-card"
    >
      <div className="flex items-center gap-2 mb-2">
        <AlertTriangle size={20} className="text-red-700 flex-shrink-0" aria-hidden="true" style={{ color: "var(--nx-sos)" }} />
        <div>
          <h3 className="text-sm font-bold m-0" style={{ color: "var(--nx-sos)" }}>
            {strings.emergencyTitle}
          </h3>
          <p className="text-xs m-0" style={{ color: "var(--nx-ink-secondary)" }}>
            {strings.emergencySubtitle}
          </p>
        </div>
      </div>

      <div
        className="emergency-card-text text-xs leading-relaxed whitespace-pre-line mt-2 font-normal"
        style={{ color: "var(--nx-ink)" }}
        data-testid="emergency-card-body"
      >
        {reply}
      </div>

      {helplines.length > 0 && (
        <div
          className="emergency-actions flex flex-wrap gap-2 mt-3 pt-3 border-t"
          style={{ borderColor: "var(--nx-sos-border)" }}
          data-testid="emergency-actions"
        >
          {helplines.map((num) => (
            <a
              key={num.tel}
              href={`tel:${num.tel}`}
              className="emergency-tel-link inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold text-white transition-colors shadow-sm focus:outline-none focus:ring-2 focus:ring-red-600 focus:ring-offset-2"
              style={{
                backgroundColor: "var(--nx-sos)",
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
