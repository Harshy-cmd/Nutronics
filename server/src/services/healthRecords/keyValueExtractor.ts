import { z } from "zod";
import { GeminiProvider } from "../llm/geminiProvider.js";

export interface ExtractedKeyValue {
  name: string;
  value: string;
  unit?: string;
  status?: "normal" | "high" | "low" | "unknown";
  verified?: boolean;
}

export interface ExtractionResult {
  candidates: ExtractedKeyValue[];
  status: "ok" | "unavailable" | "no_values";
  notice: string;
}

const candidateSchema = z.object({
  values: z
    .array(
      z.object({
        name: z.string().min(1).max(80),
        value: z.string().min(1).max(40),
        unit: z.string().max(24).optional(),
        status: z.enum(["normal", "high", "low", "unknown"]).optional(),
      })
    )
    .max(15),
});

/**
 * Lightweight deterministic fallback extraction for plain-text lab reports
 * when Gemini is disabled or unavailable.
 */
export function extractValuesHeuristically(text: string): ExtractedKeyValue[] {
  if (!text) return [];
  const patterns: Array<{
    name: string;
    regex: RegExp;
    defaultUnit?: string;
  }> = [
    { name: "HbA1c", regex: /\bHbA1c\s*[:=\-]?\s*(\d+(?:\.\d+)?)\s*(%)?/i, defaultUnit: "%" },
    { name: "Hemoglobin", regex: /\bH(?:a)?emoglobin\s*[:=\-]?\s*(\d+(?:\.\d+)?)\s*(g\/dL)?/i, defaultUnit: "g/dL" },
    { name: "WBC", regex: /\bWBC(?:\s*Count)?\s*[:=\-]?\s*(\d+(?:\.\d+)?)\s*(K\/uL|10\^3\/uL|cells\/mcL)?/i, defaultUnit: "K/uL" },
    { name: "Platelets", regex: /\bPlatelets?\s*[:=\-]?\s*(\d+(?:\.\d+)?)\s*(K\/uL|lakhs?\/mm3)?/i, defaultUnit: "K/uL" },
    { name: "Fasting Glucose", regex: /\b(?:Fasting\s+)?(?:Blood\s+)?Glucose\s*[:=\-]?\s*(\d+(?:\.\d+)?)\s*(mg\/dL)?/i, defaultUnit: "mg/dL" },
    { name: "LDL Cholesterol", regex: /\bLDL(?:\s*Cholesterol)?\s*[:=\-]?\s*(\d+(?:\.\d+)?)\s*(mg\/dL)?/i, defaultUnit: "mg/dL" },
    { name: "Total Cholesterol", regex: /\bTotal\s*Cholesterol\s*[:=\-]?\s*(\d+(?:\.\d+)?)\s*(mg\/dL)?/i, defaultUnit: "mg/dL" },
    { name: "Creatinine", regex: /\b(?:Serum\s+)?Creatinine\s*[:=\-]?\s*(\d+(?:\.\d+)?)\s*(mg\/dL)?/i, defaultUnit: "mg/dL" },
  ];

  const found: ExtractedKeyValue[] = [];
  for (const p of patterns) {
    const m = text.match(p.regex);
    if (m && m[1]) {
      found.push({
        name: p.name,
        value: m[1],
        unit: m[2] || p.defaultUnit,
        status: "unknown",
        verified: false,
      });
    }
  }
  return found;
}

/**
 * Assistive key-value extraction for lab reports using existing Gemini integration.
 * Always marks results "Extracted, please verify" and never throws or blocks saving.
 */
export async function extractLabKeyValuesAssistive(params: {
  text?: string | null;
  imageBytes?: Buffer;
  mimeType?: string;
  title?: string;
}): Promise<ExtractionResult> {
  const notice = "Extracted, please verify";
  const text = (params.text || "").trim();

  if (process.env.AI_ENABLED !== "true") {
    const heuristic = extractValuesHeuristically(text);
    return {
      candidates: heuristic,
      status: heuristic.length > 0 ? "ok" : "unavailable",
      notice,
    };
  }

  if (!text && !params.imageBytes) {
    return { candidates: [], status: "no_values", notice };
  }

  try {
    const provider = new GeminiProvider();
    const promptText = [
      "You are extracting candidate lab test measurements from a patient's uploaded health report.",
      "Return ONLY JSON matching {\"values\": [{\"name\": string, \"value\": string, \"unit\": string, \"status\": \"normal\"|\"high\"|\"low\"|\"unknown\"}]}.",
      "Only include measurements explicitly visible in the report. Never invent numbers.",
      params.title ? `Document title: ${params.title}` : "",
      text ? `Report text:\n${text.slice(0, 6000)}` : "Analyze the attached report image.",
    ]
      .filter(Boolean)
      .join("\n\n");

    const response = await provider.generateResponse(
      [
        {
          role: "system",
          content:
            "Extract factual lab test values strictly from the provided content. Return valid JSON only.",
        },
        { role: "user", content: promptText },
      ],
      {
        temperature: 0.1,
        maxTokens: 600,
        responseMimeType: "application/json",
        responseSchema: {
          type: "object",
          properties: {
            values: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  name: { type: "string" },
                  value: { type: "string" },
                  unit: { type: "string" },
                  status: { type: "string", enum: ["normal", "high", "low", "unknown"] },
                },
                required: ["name", "value"],
              },
            },
          },
          required: ["values"],
        },
      }
    );

    const parsedJson = JSON.parse(response.text || "{}");
    const parsed = candidateSchema.safeParse(parsedJson);
    if (!parsed.success) {
      const heuristic = extractValuesHeuristically(text);
      return {
        candidates: heuristic,
        status: heuristic.length > 0 ? "ok" : "no_values",
        notice,
      };
    }

    const candidates: ExtractedKeyValue[] = parsed.data.values.map((v) => ({
      ...v,
      status: v.status ?? "unknown",
      verified: false,
    }));

    return {
      candidates,
      status: candidates.length > 0 ? "ok" : "no_values",
      notice,
    };
  } catch {
    const heuristic = extractValuesHeuristically(text);
    return {
      candidates: heuristic,
      status: heuristic.length > 0 ? "ok" : "unavailable",
      notice,
    };
  }
}
