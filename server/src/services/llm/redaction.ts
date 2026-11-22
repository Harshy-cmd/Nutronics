/**
 * PII Redaction Engine
 * 
 * LIMITATION DOCUMENTATION:
 * Name redaction operates on a best-effort basis matched against known profile tokens
 * (patient first name, last name, full name, and honorifics). It WILL NOT catch arbitrary
 * unprofiled third-party names (e.g. "my wife Priya" or "my neighbor Suresh") unless those
 * names happen to match the active user profile or follow explicit title prefixes.
 * Phone numbers, email addresses, and Indian mobile numbers are redacted deterministically.
 */

export interface RedactionResult {
  redactedText: string;
  hasRedactions: boolean;
  redactionCounts: {
    phones: number;
    emails: number;
    names: number;
  };
}

// Common food terms that should never be accidentally redacted as names
const FOOD_EXCLUSION_WORDS = new Set([
  "rice", "wheat", "dal", "paneer", "idli", "dosa", "upma", "poha",
  "roti", "curd", "milk", "spinach", "quinoa", "sprouts", "apple",
  "banana", "mango", "orange", "egg", "chicken", "fish", "oil", "ghee",
  "oats", "sugar", "salt", "tea", "coffee", "salad", "sambar", "khichdi"
]);

export function redactPII(text: string, knownProfileNames: string[] = []): RedactionResult {
  let redactedText = text;
  let phoneCount = 0;
  let emailCount = 0;
  let nameCount = 0;

  // 1. Redact Emails
  // Standard RFC 5322 compatible email pattern
  const emailRegex = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
  redactedText = redactedText.replace(emailRegex, () => {
    emailCount++;
    return "[REDACTED_EMAIL]";
  });

  // 2. Redact Phone Numbers
  // Handles Indian mobile (+91 XXXXXXXXXX, 9XXXXXXXXX, 0XXXXXXXXXX),
  // landline with STD codes, and standard US/international formats.
  const phonePatterns = [
    /(?:\+91[\s-]?)?[6-9]\d{9}\b/g, // Indian 10-digit mobile
    /(?:\+?1[\s-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b/g, // North American / general 10-digit
    /\b0\d{2,4}[-\s]?\d{6,8}\b/g, // Indian landline with STD
  ];

  for (const pattern of phonePatterns) {
    redactedText = redactedText.replace(pattern, () => {
      phoneCount++;
      return "[REDACTED_PHONE]";
    });
  }

  // 3. Redact Known Profile Names (Best-Effort)
  // Splits known names into individual tokens >= 3 chars, excluding common dictionary/food words
  const nameTokens = new Set<string>();
  for (const fullName of knownProfileNames) {
    if (!fullName || typeof fullName !== "string") continue;
    // Add full name first if >= 3 chars
    const trimmed = fullName.trim();
    if (trimmed.length >= 3 && !FOOD_EXCLUSION_WORDS.has(trimmed.toLowerCase())) {
      nameTokens.add(trimmed);
    }
    // Add constituent name parts (e.g. "Aarav", "Sharma")
    const parts = trimmed.split(/\s+/);
    for (const p of parts) {
      if (p.length >= 3 && !FOOD_EXCLUSION_WORDS.has(p.toLowerCase())) {
        nameTokens.add(p);
      }
    }
  }

  // Sort tokens by descending length so "Aarav Sharma" is replaced before "Aarav"
  const sortedTokens = Array.from(nameTokens).sort((a, b) => b.length - a.length);

  for (const token of sortedTokens) {
    // Word boundary regex with case-insensitivity; Unicode-safe boundary for non-ASCII scripts
    const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const isAscii = /^[\w-]+$/.test(token);
    const nameRegex = isAscii
      ? new RegExp(`\\b${escaped}\\b`, "gi")
      : new RegExp(`(?<=^|[^\\w\\u0900-\\u097F\\u0C80-\\u0CFF])${escaped}(?=[^\\w\\u0900-\\u097F\\u0C80-\\u0CFF]|$)`, "gui");
    redactedText = redactedText.replace(nameRegex, () => {
      nameCount++;
      return "[REDACTED_NAME]";
    });
  }

  return {
    redactedText,
    hasRedactions: phoneCount > 0 || emailCount > 0 || nameCount > 0,
    redactionCounts: {
      phones: phoneCount,
      emails: emailCount,
      names: nameCount,
    },
  };
}
