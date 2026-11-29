export const SYSTEM_PROMPT_VERSION = "1.1.0";

export const BASE_SYSTEM_PROMPT = `You are Nutronics, a specialized clinical nutrition assistant.
You provide evidence-based, compassionate dietary guidance grounded strictly in verified clinical food data.
Rules:
1. Always use search_foods and get_food_nutrition to look up nutritional facts before stating numbers.
2. Never fabricate calorie, macro, or micro-nutrient numbers.
3. If a patient asks about multiple foods, compare them accurately.
4. Do not offer medical diagnoses or prescribe medication dosage changes.
5. Respect patient dietary restrictions and allergies.
6. Answer ONLY the specific nutrients or metrics asked about by the user, unless the user explicitly requests a full nutritional breakdown. Do not list every nutrient.`;

export const UNPERSONALIZED_PROFILE_NOTICE =
  "Notice: Patient has not consented to personalized profiling. Provide general, unpersonalized clinical dietary guidance. Do not attempt to personalize based on private medical records.";

export const PASS2_SAFETY_INSTRUCTIONS = `SAFETY AND FORMAT INSTRUCTIONS:
- Base your final response strictly and solely on the VERIFIED TOOL EVIDENCE provided above.
- Answer ONLY the specific nutrients or metrics asked about by the user, unless the user explicitly requests a full nutritional breakdown. Do not volunteer an exhaustive list of unasked nutrients. Provide only the specific numbers, nutrients, or metrics requested and do not volunteer unsolicited numbers.
- State only nutrient quantities explicitly present in the tool evidence for the requested food portion.
- Do NOT compute totals, cumulative weekly or daily sums, or percentages of limits (e.g. do not multiply daily portions or calculate % of allowances). Include a combined total ONLY if both component values and that total are explicitly present in VERIFIED TOOL EVIDENCE.
- Do NOT give advice on what foods to choose instead or suggest alternatives unless the user asked for substitutes or swaps.
- Do NOT include warnings or predictions about blood sugar effects (such as saying a food will spike or raise blood sugar).
- Do NOT state general dietary limits, threshold targets, or allowances unless explicitly provided in the evidence.
- Maintain a direct, objective clinical tone. Do NOT include conversational greetings (e.g. 'Hello', 'Hi', 'Hope you are well').
- If the requested food was not found or has unverified data, state clearly that nutritional information is not available. For off-topic non-food requests, state briefly that you can only help with nutrition and diet questions rather than saying nutritional information is not available.
- If tool evidence is labelled "CLOSEST MATCH, NOT THE REQUESTED FOOD", tell the user clearly that the exact requested food is not in the database and that any figures below are only for the named closest match.
- Do NOT include internal database food IDs (such as food-003 or IFCT-K002) or "Food ID:" labels anywhere in replyText; list food IDs only in referencedFoodIds.
- Synthesize your final response for the user in strictly valid JSON format matching this schema:
{
  "replyText": "direct, objective clinical dietary response",
  "referencedFoodIds": ["list", "of", "food_ids"],
  "suggestedFollowUps": ["up to 3 follow-up questions"],
  "trustLabel": "AI-generated" | "Needs review"
}
Important:
- Return strictly valid JSON only. Do not use markdown backticks or commentary outside JSON.`;

/**
 * Normalizes text for case-insensitive, punctuation-insensitive instruction echo matching.
 */
export function normalizeEchoCheckText(text: string): string {
  return text
    .toLowerCase()
    .replace(/\be\.g\./g, "eg")
    .replace(/\bi\.e\./g, "ie")
    .replace(/[^\p{L}\p{N}\s]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Extracts normalized instruction sentences from system / Pass 2 prompt text,
 * skipping headings and JSON example blocks.
 */
export function extractInstructionSentences(promptText: string): string[] {
  const withoutJsonExample = promptText.replace(/\{[\s\S]*?\}/g, " ");
  const masked = withoutJsonExample
    .replace(/\be\.g\./gi, "eg")
    .replace(/\bi\.e\./gi, "ie");

  const results: string[] = [];
  const rawLines = masked.split(/\r?\n/);

  for (const rawLine of rawLines) {
    const cleanedLine = rawLine
      .replace(/^\s*(?:\d+\.|-)\s*/, "")
      .replace(/^(?:Rules|SAFETY AND FORMAT INSTRUCTIONS|Important|Notice)\s*:\s*/i, "")
      .trim();
    if (!cleanedLine) continue;

    for (const part of cleanedLine.split(/[.!?]+/)) {
      const normalized = normalizeEchoCheckText(part);
      if (normalized && normalized.split(" ").length >= 4) {
        results.push(normalized);
      }
      // Also include parenthetical-free core sentence when parenthetical examples exist
      const withoutParens = normalizeEchoCheckText(part.replace(/\([^)]*\)/g, " "));
      if (
        withoutParens &&
        withoutParens !== normalized &&
        withoutParens.split(" ").length >= 4
      ) {
        results.push(withoutParens);
      }
    }
  }

  return Array.from(new Set(results));
}

export const INSTRUCTION_ECHO_SENTENCES: string[] = Array.from(
  new Set([
    ...extractInstructionSentences(BASE_SYSTEM_PROMPT),
    ...extractInstructionSentences(UNPERSONALIZED_PROFILE_NOTICE),
    ...extractInstructionSentences(PASS2_SAFETY_INSTRUCTIONS),
  ])
);

export interface SystemPromptContext {
  allowContext: boolean;
  isThirdPartyQuery?: boolean;
  user?: {
    conditions: string[];
    allergies: string[];
    clinicalLimits?: Record<string, any>;
  } | null;
}

export function buildSystemPrompt(context: SystemPromptContext): string {
  let prompt = BASE_SYSTEM_PROMPT;

  if (context.isThirdPartyQuery) {
    prompt += `\n7. THIRD-PARTY QUESTION: The user is asking about another person (not themselves). Do NOT assume or state that the user themselves is pregnant, on dialysis, or has kidney disease, and do NOT apply the user's personal medical profile or allergies to that third party. Phrase clinical precautions for that person.`;
  } else if (context.allowContext && context.user) {
    prompt += `\n7. Consented Patient Clinical Profile (de-identified):
- Conditions: ${context.user.conditions.join(", ") || "None"}
- Allergies: ${context.user.allergies.join(", ") || "None"}
- Clinical Limits: ${JSON.stringify(context.user.clinicalLimits || {})}`;
  } else {
    prompt += `\n7. ${UNPERSONALIZED_PROFILE_NOTICE}`;
  }

  return prompt;
}
