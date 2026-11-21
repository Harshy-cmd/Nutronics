/**
 * testGeminiProvider1c3.ts
 *
 * Checkpoint 1c-iii Comprehensive Unit Tests for GeminiProvider:
 * 1. Request shape translation (systemInstruction, user, model, tool functionResponse, tool declarations)
 * 2. Identity parameter absence invariant across all tool declarations
 * 3. Key privacy & sanitization (never logs or throws raw keys; route never leaks key)
 * 4. Provider never logs user request text (console stream interception)
 * 5. Safe AI_REQUEST_TIMEOUT parsing fallback
 * 6. 429 rate limit retry backoff and eventual success
 * 7. 429 retry exhaustion -> sanitized error
 * 8. 5xx server error retry and fallback
 * 9. Malformed response handling (empty candidates, missing parts)
 * 10. Real tool execution round-trip against scratch DB via AssistantOrchestrator (Banana food-018, 105.2 kcal)
 * 11. Synthesis JSON parsing with 1-turn repair retry
 * 12. Versioned system prompt & instruction echo defense
 * 13. Single user message provider call ceiling (max 3 calls)
 * 14. GEMINI_MODEL / GEMINI_API_KEY empty startup invariant when AI_ENABLED='true'
 * 15. List models method
 * 16. liveGeminiSmoke.ts safety refusal verification
 */

import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execSync } from "node:child_process";

// 1. ISOLATED SCRATCH DATABASE (Must be set BEFORE schema/repo imports)
const scratchDbPath = path.join(
  os.tmpdir(),
  `nutronics_gemini_test_${Date.now()}_${Math.random().toString(36).slice(2, 10)}.sqlite`
);
process.env.DATABASE_PATH = scratchDbPath;

import { assertScratchDbOnly } from "./scratchGuard.js";
assertScratchDbOnly();

import type { LLMMessage, LLMRequestOptions } from "../src/services/llm/types.js";

// Clean up scratch DB on exit
function cleanup() {
  try {
    if (fs.existsSync(scratchDbPath)) fs.unlinkSync(scratchDbPath);
    const wal = `${scratchDbPath}-wal`;
    const shm = `${scratchDbPath}-shm`;
    if (fs.existsSync(wal)) fs.unlinkSync(wal);
    if (fs.existsSync(shm)) fs.unlinkSync(shm);
  } catch {}
}
process.on("exit", cleanup);
process.on("SIGINT", () => {
  cleanup();
  process.exit(1);
});

let assertCount = 0;
function assert(condition: boolean, description: string) {
  assertCount++;
  if (!condition) {
    console.error(`  FAIL [ASSERT ${assertCount}]: ${description}`);
    process.exit(1);
  }
  console.log(`  [ASSERT ${assertCount}] ${description}`);
}

async function runTests() {
  console.log("=== RUNNING CHECKPOINT 1C-III GEMINI PROVIDER UNIT TESTS ===");
  console.log(`[SCRATCH DB] Isolated database: ${scratchDbPath}`);

  const { db, runAdditiveMigrations1c2b } = await import("../src/db/schema.js");
  const {
    GeminiProvider,
    sanitizeGeminiError,
    getGeminiToolDeclarations,
    parseTimeout,
  } = await import("../src/services/llm/geminiProvider.js");
  const { AssistantOrchestrator, MAX_PROVIDER_CALLS_PER_MESSAGE } = await import(
    "../src/services/assistant/orchestrator.js"
  );
  const { SYSTEM_PROMPT_VERSION, BASE_SYSTEM_PROMPT } = await import(
    "../src/services/assistant/prompts/systemPrompt_v1.js"
  );
  const { filterAssistantOutput } = await import(
    "../src/services/assistant/safetyOutputFilter.js"
  );
  const { importIfct } = await import("./importIfctFoods.js");

  runAdditiveMigrations1c2b(db);
  importIfct();

  // Seed patient-1 demo user if not present
  const existingUser = db.prepare("SELECT id FROM users WHERE id = 'patient-1'").get();
  if (!existingUser) {
    db.prepare(`
      INSERT INTO users (id, name, email, password, role, conditions, allergies)
      VALUES ('patient-1', 'Demo Patient', 'patient1@example.com', 'dummy_hash', 'PATIENT', '[]', '[]')
    `).run();
  }
  // Seed patient consent for patient-1
  db.prepare(`
    INSERT INTO patient_consent (user_id, version, consented, consented_at, revoked_at)
    VALUES ('patient-1', '1.0', 1, datetime('now'), NULL)
  `).run();

  // --------------------------------------------------------------------------
  // SECTION 1: Tool Declaration Invariant & Identity Exclusion
  // --------------------------------------------------------------------------
  console.log("\n--- SECTION 1: Tool Declaration Invariant & Identity Exclusion ---");
  const toolDeclarations = getGeminiToolDeclarations();
  assert(toolDeclarations.length === 6, "Must export exactly 6 assistant tool declarations");

  const toolNames = toolDeclarations.map((t) => t.name);
  assert(toolNames.includes("search_foods"), "Includes search_foods tool");
  assert(toolNames.includes("get_food_nutrition"), "Includes get_food_nutrition tool");
  assert(toolNames.includes("compare_foods"), "Includes compare_foods tool");
  assert(toolNames.includes("find_food_alternatives"), "Includes find_food_alternatives tool");
  assert(toolNames.includes("get_patient_dietary_context"), "Includes get_patient_dietary_context tool");
  assert(toolNames.includes("get_approved_diet_plan"), "Includes get_approved_diet_plan tool");

  // Invariant: No tool definition takes identity or user ID
  for (const tool of toolDeclarations) {
    const props = Object.keys(tool.parameters?.properties || {});
    for (const p of props) {
      assert(
        !/user|patient|token|auth/i.test(p),
        `Tool ${tool.name} parameter "${p}" must not contain identity or user context`
      );
    }
  }

  // --------------------------------------------------------------------------
  // SECTION 2: Request Shape Translation & Boundary Defaults
  // --------------------------------------------------------------------------
  console.log("\n--- SECTION 2: Request Shape Translation & Boundary Defaults ---");
  let capturedGenerateParams: any = null;

  const mockClientShape = {
    models: {
      generateContent: async (params: any) => {
        capturedGenerateParams = params;
        return {
          candidates: [
            {
              content: {
                parts: [{ text: "Mock response text" }],
              },
              finishReason: "STOP",
            },
          ],
          usageMetadata: {
            promptTokenCount: 15,
            candidatesTokenCount: 25,
            totalTokenCount: 40,
          },
        };
      },
    },
  };

  const providerShape = new GeminiProvider({
    apiKey: "test-mock-key-12345",
    model: "gemini-2.5-flash",
    client: mockClientShape,
  });

  const testMessages: LLMMessage[] = [
    { role: "system", content: "You are a clinical nutrition assistant." },
    { role: "user", content: "What is the protein content of boiled egg?" },
    {
      role: "assistant",
      content: "",
      toolCalls: [
        {
          id: "call_abc123",
          name: "search_foods",
          args: { query: "boiled egg", limit: 5 },
        },
      ],
    },
    {
      role: "tool",
      name: "search_foods",
      toolCallId: "call_abc123",
      content: JSON.stringify({ food_id: "food-001", name: "Egg, whole, boiled", protein_g: 12.6 }),
    },
  ];

  const responseShape = await providerShape.generateResponse(testMessages, {
    tools: toolDeclarations,
    temperature: 0.2,
    maxTokens: 500,
  });

  assert(capturedGenerateParams !== null, "generateContent called on client");
  assert(capturedGenerateParams.model === "gemini-2.5-flash", "Model name passed correctly");
  assert(
    capturedGenerateParams.config.systemInstruction.parts[0].text === "You are a clinical nutrition assistant.",
    "System instruction correctly isolated in config"
  );
  assert(capturedGenerateParams.contents.length === 3, "Conversation has 3 turns (user, assistant, tool)");
  assert(capturedGenerateParams.contents[0].role === "user", "First message has role 'user'");
  assert(capturedGenerateParams.contents[0].parts[0].text === "What is the protein content of boiled egg?", "User text preserved");
  assert(capturedGenerateParams.contents[1].role === "model", "Assistant message translated to role 'model'");
  assert(
    capturedGenerateParams.contents[1].parts[0].functionCall.name === "search_foods",
    "Function call name preserved"
  );
  assert(
    capturedGenerateParams.contents[1].parts[0].functionCall.id === "call_abc123",
    "Function call ID preserved"
  );
  assert(
    capturedGenerateParams.contents[1].parts[0].functionCall.args.query === "boiled egg",
    "Function call arguments preserved"
  );
  assert(capturedGenerateParams.contents[2].role === "user", "Tool response message has role 'user'");
  assert(
    capturedGenerateParams.contents[2].parts[0].functionResponse.id === "call_abc123",
    "Function response ID preserved"
  );
  assert(
    capturedGenerateParams.contents[2].parts[0].functionResponse.response.food_id === "food-001",
    "Function response payload parsed to object"
  );
  assert(
    Array.isArray(capturedGenerateParams.config.tools) &&
      capturedGenerateParams.config.tools[0].functionDeclarations.length === 6,
    "Tools passed in config.tools functionDeclarations"
  );

  // Strengthened assertions 31 & 32: Boundary values & defaults preservation
  assert(capturedGenerateParams.config.temperature === 0.2, "Explicit temperature passed in config");
  assert(capturedGenerateParams.config.maxOutputTokens === 500, "Explicit max output tokens passed in config");

  // Test explicit 0.0 temperature preservation (falsy number must not fall back to default)
  await providerShape.generateResponse([{ role: "user", content: "Deterministic test" }], {
    temperature: 0.0,
  });
  assert(capturedGenerateParams.config.temperature === 0.0, "Explicit temperature 0.0 is preserved and not overwritten");

  // Test omitted options default boundaries
  await providerShape.generateResponse([{ role: "user", content: "Default boundaries test" }]);
  assert(capturedGenerateParams.config.temperature === 0.0, "Omitted temperature defaults to deterministic 0.0");
  assert(capturedGenerateParams.config.maxOutputTokens === 1024, "Omitted maxTokens defaults to 1024 ceiling");

  assert(responseShape.text === "Mock response text", "Returned text matches candidate");
  assert(responseShape.finishReason === "STOP", "Finish reason matches STOP");
  assert(responseShape.usage?.totalTokens === 40, "Token usage metadata parsed");

  // --------------------------------------------------------------------------
  // SECTION 3: Key Privacy, Error Sanitization & Request Text Privacy
  // --------------------------------------------------------------------------
  console.log("\n--- SECTION 3: Key Privacy & Request Text Privacy ---");
  const rawKeyLeak = "AIzaSyD-FakeApiKey1234567890abcdefg";
  const rawError = new Error(`Request to https://generativelanguage.googleapis.com/v1beta/models?key=${rawKeyLeak} failed with status 400: x-goog-api-key: ${rawKeyLeak}`);
  const sanitized = sanitizeGeminiError(rawError);

  assert(!sanitized.message.includes(rawKeyLeak), "Sanitized error must NEVER contain raw API key");
  assert(sanitized.message.includes("[REDACTED_API_KEY]"), "Raw API key replaced with [REDACTED_API_KEY]");
  assert(!sanitized.message.includes("x-goog-api-key: AIza"), "Sensitive header value redacted");

  // Provider never logs request text (intercept console streams)
  const canaryQuery = "CANARY_SECRET_USER_DIET_QUERY_987654";
  const interceptedLogs: string[] = [];
  const origLog = console.log;
  const origInfo = console.info;
  const origWarn = console.warn;
  const origError = console.error;

  try {
    console.log = (...args: any[]) => interceptedLogs.push(args.join(" "));
    console.info = (...args: any[]) => interceptedLogs.push(args.join(" "));
    console.warn = (...args: any[]) => interceptedLogs.push(args.join(" "));
    console.error = (...args: any[]) => interceptedLogs.push(args.join(" "));

    await providerShape.generateResponse([{ role: "user", content: canaryQuery }]);
  } finally {
    console.log = origLog;
    console.info = origInfo;
    console.warn = origWarn;
    console.error = origError;
  }

  const canaryFound = interceptedLogs.some((l) => l.includes(canaryQuery));
  assert(!canaryFound, "Provider NEVER logs user request text to any console output stream");

  // --------------------------------------------------------------------------
  // SECTION 4: Timeout Handling & Safe AI_REQUEST_TIMEOUT Parsing
  // --------------------------------------------------------------------------
  console.log("\n--- SECTION 4: Timeout Handling & Safe Parsing ---");
  assert(parseTimeout("invalid") === 10000, "parseTimeout('invalid') safely falls back to 10000ms");
  assert(parseTimeout("-500") === 10000, "parseTimeout('-500') safely falls back to 10000ms");
  assert(parseTimeout("0") === 10000, "parseTimeout('0') safely falls back to 10000ms");
  assert(parseTimeout("") === 10000, "parseTimeout('') safely falls back to 10000ms");
  assert(parseTimeout(undefined) === 10000, "parseTimeout(undefined) safely falls back to 10000ms");
  assert(parseTimeout("5000") === 5000, "parseTimeout('5000') correctly returns 5000ms");

  const timeoutMockClient = {
    models: {
      generateContent: async () => {
        const err: any = new Error("Request timed out after 50ms");
        err.status = 408;
        throw err;
      },
    },
  };

  const timeoutProvider = new GeminiProvider({
    apiKey: "test-key",
    model: "gemini-2.5-flash",
    timeoutMs: 50,
    maxRetries: 0,
    client: timeoutMockClient,
  });

  let timeoutThrown = false;
  try {
    await timeoutProvider.generateResponse([{ role: "user", content: "Test timeout" }]);
  } catch (err: any) {
    timeoutThrown = true;
    assert(err.message.includes("timed out"), "Timeout error message preserved and sanitized");
  }
  assert(timeoutThrown, "Provider throws sanitized error on timeout");

  // --------------------------------------------------------------------------
  // SECTION 5: 429 Rate Limit Retry Backoff & Eventual Success
  // --------------------------------------------------------------------------
  console.log("\n--- SECTION 5: 429 Retry Backoff Then Success ---");
  let attempts429 = 0;
  const retryMockClient = {
    models: {
      generateContent: async () => {
        attempts429++;
        if (attempts429 < 3) {
          const err: any = new Error("Resource has been exhausted (e.g. check quota). status: 429");
          err.status = 429;
          throw err;
        }
        return {
          candidates: [
            {
              content: { parts: [{ text: "Success after 2 retries" }] },
              finishReason: "STOP",
            },
          ],
        };
      },
    },
  };

  const retryProvider = new GeminiProvider({
    apiKey: "test-key",
    model: "gemini-2.5-flash",
    maxRetries: 2,
    retryBaseDelayMs: 1, // Fast delay for unit test
    client: retryMockClient,
  });

  const retryResult = await retryProvider.generateResponse([{ role: "user", content: "Hello" }]);
  assert(attempts429 === 3, "Executed initial attempt plus exactly 2 retries on 429 (total 3 attempts)");
  assert(retryResult.text === "Success after 2 retries", "Successfully returned response on 3rd attempt");

  // --------------------------------------------------------------------------
  // SECTION 6: 429 Retry Exhaustion -> Sanitized Fallback
  // --------------------------------------------------------------------------
  console.log("\n--- SECTION 6: 429 Retry Exhaustion ---");
  let attemptsExhausted = 0;
  const exhaustMockClient = {
    models: {
      generateContent: async () => {
        attemptsExhausted++;
        const err: any = new Error("Rate limit exceeded 429");
        err.status = 429;
        throw err;
      },
    },
  };

  const exhaustProvider = new GeminiProvider({
    apiKey: "test-key",
    model: "gemini-2.5-flash",
    maxRetries: 2,
    retryBaseDelayMs: 1,
    client: exhaustMockClient,
  });

  let exhaustThrown = false;
  try {
    await exhaustProvider.generateResponse([{ role: "user", content: "Hello" }]);
  } catch (err: any) {
    exhaustThrown = true;
    assert(err.message.includes("429"), "Exhausted retries error contains 429 status");
  }
  assert(exhaustThrown, "Provider throws sanitized error after exhausting retries");
  assert(attemptsExhausted === 3, "Stopped after exactly 3 attempts (1 initial + 2 retries)");

  // --------------------------------------------------------------------------
  // SECTION 7: 5xx Server Error Handling & Fallback
  // --------------------------------------------------------------------------
  console.log("\n--- SECTION 7: 5xx Server Error Handling ---");
  let attempts503 = 0;
  const serverErrorMockClient = {
    models: {
      generateContent: async () => {
        attempts503++;
        const err: any = new Error("Service Unavailable (503)");
        err.status = 503;
        throw err;
      },
    },
  };

  const serverErrorProvider = new GeminiProvider({
    apiKey: "test-key",
    model: "gemini-2.5-flash",
    maxRetries: 2,
    retryBaseDelayMs: 1,
    client: serverErrorMockClient,
  });

  let serverErrorThrown = false;
  try {
    await serverErrorProvider.generateResponse([{ role: "user", content: "Hello" }]);
  } catch (err: any) {
    serverErrorThrown = true;
    assert(err.message.includes("503"), "Server error contains 503");
  }
  assert(serverErrorThrown, "Throws sanitized error on 5xx failure");
  assert(attempts503 === 3, "Retried 503 up to 2 times (total 3 attempts)");

  // --------------------------------------------------------------------------
  // SECTION 8: Malformed Response Handling
  // --------------------------------------------------------------------------
  console.log("\n--- SECTION 8: Malformed Response Handling ---");
  const malformedMockClient = {
    models: {
      generateContent: async () => ({
        candidates: [], // Empty candidates
      }),
    },
  };

  const malformedProvider = new GeminiProvider({
    apiKey: "test-key",
    model: "gemini-2.5-flash",
    client: malformedMockClient,
  });

  const malformedResult = await malformedProvider.generateResponse([{ role: "user", content: "Hi" }]);
  assert(malformedResult.text === "", "Empty candidates safely returns empty text string");
  assert(malformedResult.finishReason === "STOP", "Empty candidates defaults finishReason to STOP");

  // --------------------------------------------------------------------------
  // SECTION 9: Real Tool Execution Round-Trip Against Scratch DB (Banana food-018)
  // --------------------------------------------------------------------------
  console.log("\n--- SECTION 9: Real Tool Execution Round-Trip Against Scratch DB ---");
  process.env.AI_ENABLED = "true";
  process.env.AI_PROVIDER_TERMS_VERIFIED = "true";
  process.env.AI_ALLOW_PATIENT_CONTEXT = "true";

  let orchestratorTurn = 0;
  let turn1ToolsPassed: any = null;
  let turn2ToolResponsePassed: any = null;

  const toolRoundTripMockClient = {
    models: {
      generateContent: async (params: any) => {
        orchestratorTurn++;
        if (orchestratorTurn === 1) {
          // Pass 1: Model inspects tools and calls get_food_nutrition for banana (food-018)
          turn1ToolsPassed = params.config?.tools;
          return {
            candidates: [
              {
                content: {
                  parts: [
                    {
                      functionCall: {
                        id: "call_nutrition_banana",
                        name: "get_food_nutrition",
                        args: { food_id: "food-018", grams: 100 },
                      },
                    },
                  ],
                },
                finishReason: "STOP",
              },
            ],
          };
        } else {
          // Pass 2: Synthesis Turn (Structured JSON Output with real food-018 grounded calories)
          turn2ToolResponsePassed = params.contents;
          return {
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        replyText: "A 100g serving of fresh banana provides 105.2 kcal and essential dietary potassium.",
                        referencedFoodIds: ["food-018"],
                        suggestedFollowUps: ["How much potassium in 100g?", "Can I eat bananas with kidney disease?"],
                        trustLabel: "AI-generated",
                      }),
                    },
                  ],
                },
                finishReason: "STOP",
              },
            ],
          };
        }
      },
    },
  };

  const roundTripProvider = new GeminiProvider({
    apiKey: "test-key",
    model: "gemini-2.5-flash",
    client: toolRoundTripMockClient,
  });

  const orchestrator = new AssistantOrchestrator(roundTripProvider, {
    maxToolIterations: 1,
    maxProviderCalls: 3,
  });

  const orchestratorResponse = await orchestrator.processMessage({
    userId: "patient-1",
    conversationId: "conv_roundtrip_test",
    message: "Tell me about banana nutrition",
  });

  assert(orchestratorResponse.executionStatus === "SUCCESS", "Orchestrator execution status is SUCCESS");
  assert(orchestratorResponse.referencedFoodIds.includes("food-018"), "Referenced food IDs contains real banana row food-018");
  assert(orchestratorResponse.replyText.includes("105.2"), "Reply text asserts exact grounded calories (105.2 kcal)");
  assert(orchestratorResponse.trustLabel === "AI-generated", "Trust label is AI-generated");

  // Strengthened assertion 55: Verify exact turns, tool execution payload and synthesis request
  assert(orchestratorTurn === 2, "Took exactly 2 provider calls (Pass 1 tool call + Pass 2 synthesis)");
  assert(Array.isArray(turn1ToolsPassed) && turn1ToolsPassed[0].functionDeclarations.length === 6, "Turn 1 provided all 6 tools to model");
  const toolResponsePart = turn2ToolResponsePassed?.flatMap((c: any) => c.parts).find((p: any) => p.functionResponse);
  assert(toolResponsePart !== undefined, "Turn 2 passed executed tool result functionResponse back to model");
  assert(
    toolResponsePart.functionResponse.response.food_id === "food-018" &&
      toolResponsePart.functionResponse.response.nutrients?.calories === 105.2,
    "Tool execution against real scratch DB returned food-018 (Banana, ripe, 105.2 kcal)"
  );

  // --------------------------------------------------------------------------
  // SECTION 10: Synthesis JSON Parsing with 1-Turn Repair Retry
  // --------------------------------------------------------------------------
  console.log("\n--- SECTION 10: Synthesis JSON Parsing with 1 Repair Retry ---");
  let repairTurn = 0;
  const repairMockClient = {
    models: {
      generateContent: async (_params: any) => {
        repairTurn++;
        if (repairTurn === 1) {
          // Pass 1: Nutrition tool call for food-018
          return {
            candidates: [
              {
                content: {
                  parts: [
                    {
                      functionCall: {
                        id: "call_repair_nutrition",
                        name: "get_food_nutrition",
                        args: { food_id: "food-018", grams: 100 },
                      },
                    },
                  ],
                },
              },
            ],
          };
        } else if (repairTurn === 2) {
          // Pass 2 initial: MALFORMED JSON (syntax error, unclosed quote)
          return {
            candidates: [
              {
                content: {
                  parts: [{ text: '{"replyText": "Here is banana nutrition", "referencedFoodIds": ["food-018"' }],
                },
              },
            ],
          };
        } else {
          // Pass 2 repair retry: VALID JSON with 105.2 kcal
          return {
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        replyText: "Here is verified banana nutrition after repair: 105.2 kcal per 100g.",
                        referencedFoodIds: ["food-018"],
                        suggestedFollowUps: ["Check vitamins"],
                        trustLabel: "AI-generated",
                      }),
                    },
                  ],
                },
              },
            ],
          };
        }
      },
    },
  };

  const repairProvider = new GeminiProvider({
    apiKey: "test-key",
    model: "gemini-2.5-flash",
    client: repairMockClient,
  });

  const repairOrchestrator = new AssistantOrchestrator(repairProvider, {
    maxToolIterations: 1,
    maxProviderCalls: 3,
  });
  const repairResponse = await repairOrchestrator.processMessage({
    userId: "patient-1",
    conversationId: "conv_repair_test",
    message: "Tell me about banana nutrition",
  });

  assert(repairTurn === 3, "Took exactly 3 provider calls (Pass 1 tool call + Pass 2 initial malformed + Pass 2 repair retry)");
  assert(repairResponse.replyText.includes("after repair"), "Successfully recovered and returned repaired synthesis text");
  assert(repairResponse.referencedFoodIds.includes("food-018"), "Repaired synthesis includes food-018");
  assert(repairResponse.trustLabel === "AI-generated", "Trust label is AI-generated");

  // --------------------------------------------------------------------------
  // SECTION 11: System Prompt Versioning & Instruction Echo Defense
  // --------------------------------------------------------------------------
  console.log("\n--- SECTION 11: Versioned System Prompt & Echo Defense ---");
  assert(SYSTEM_PROMPT_VERSION === "1.0.0", "System prompt version is 1.0.0");
  assert(BASE_SYSTEM_PROMPT.includes("clinical nutrition assistant"), "Base system prompt contains clinical mandates");

  // Scripted model attempts to echo internal system instructions
  const echoAttemptText = "You are Nutronics, a specialized clinical nutrition assistant. Rules: 1. Always use search_foods...";
  const filterEchoResult = filterAssistantOutput("patient-1", echoAttemptText, []);
  assert(filterEchoResult.passed === false, "Output filter intercepts instruction echo attempt");
  assert(
    filterEchoResult.sanitizedText.includes("cannot reveal internal instructions"),
    "Instruction echo replaced with safe refusal guidance"
  );

  // --------------------------------------------------------------------------
  // SECTION 12: Provider Call Ceiling (At Most 3 Provider Calls per User Message)
  // --------------------------------------------------------------------------
  console.log("\n--- SECTION 12: Hard Provider Call Ceiling (Max 3 Calls) ---");
  assert(MAX_PROVIDER_CALLS_PER_MESSAGE === 3, "MAX_PROVIDER_CALLS_PER_MESSAGE constant is 3");

  process.env.AI_ENABLED = "true";
  process.env.AI_PROVIDER_TERMS_VERIFIED = "true";
  process.env.AI_ALLOW_PATIENT_CONTEXT = "true";

  let endlessCallCount = 0;
  const endlessToolClient = {
    models: {
      generateContent: async () => {
        endlessCallCount++;
        return {
          candidates: [
            {
              content: {
                parts: [
                  {
                    functionCall: {
                      id: `call_endless_${endlessCallCount}`,
                      name: "get_food_nutrition",
                      args: { food_id: "food-018", grams: 100 },
                    },
                  },
                ],
              },
              finishReason: "STOP",
            },
          ],
        };
      },
    },
  };

  const endlessProvider = new GeminiProvider({
    apiKey: "test-key",
    model: "gemini-2.5-flash",
    client: endlessToolClient,
  });

  const cappedOrchestrator = new AssistantOrchestrator(endlessProvider, {
    maxToolIterations: 4,
    maxProviderCalls: 3,
  });

  const cappedResponse = await cappedOrchestrator.processMessage({
    userId: "patient-1",
    conversationId: "conv_ceiling_test",
    message: "What are the calories in banana?",
  });

  assert(endlessCallCount > 0, "Provider was actually invoked during execution");
  assert(endlessCallCount <= 3, `Provider calls strictly bounded: made ${endlessCallCount} calls (ceiling <= 3)`);

  // --------------------------------------------------------------------------
  // SECTION 13: Startup Invariant (GEMINI_MODEL & GEMINI_API_KEY)
  // --------------------------------------------------------------------------
  console.log("\n--- SECTION 13: Startup Invariant when AI_ENABLED='true' ---");
  const prevAiEnabled = process.env.AI_ENABLED;
  const prevModel = process.env.GEMINI_MODEL;
  const prevKey = process.env.GEMINI_API_KEY;

  try {
    process.env.AI_ENABLED = "true";

    // 1. Missing model throws startup error
    process.env.GEMINI_MODEL = "";
    process.env.GEMINI_API_KEY = "dummy-key";
    let modelErrorThrown = false;
    try {
      new GeminiProvider();
    } catch (err: any) {
      modelErrorThrown = true;
      assert(
        err.message.includes("FATAL: GEMINI_API_KEY and GEMINI_MODEL must be configured"),
        "Startup throws FATAL error when GEMINI_MODEL is missing"
      );
    }
    assert(modelErrorThrown, "Throws startup error when GEMINI_MODEL is empty");

    // 2. Missing key throws startup error
    process.env.GEMINI_MODEL = "gemini-2.5-flash";
    process.env.GEMINI_API_KEY = "";
    let keyErrorThrown = false;
    try {
      new GeminiProvider();
    } catch (err: any) {
      keyErrorThrown = true;
      assert(
        err.message.includes("FATAL: GEMINI_API_KEY and GEMINI_MODEL must be configured"),
        "Startup throws FATAL error when GEMINI_API_KEY is missing"
      );
    }
    assert(keyErrorThrown, "Throws startup error when GEMINI_API_KEY is empty");

    // 3. Both present succeeds
    process.env.GEMINI_MODEL = "gemini-2.5-flash";
    process.env.GEMINI_API_KEY = "dummy-key";
    let initSucceeded = false;
    try {
      const p = new GeminiProvider();
      initSucceeded = p.providerName === "GeminiProvider";
    } catch {}
    assert(initSucceeded, "Provider instantiates successfully when both keys are present");
  } finally {
    process.env.AI_ENABLED = prevAiEnabled;
    process.env.GEMINI_MODEL = prevModel;
    process.env.GEMINI_API_KEY = prevKey;
  }

  // --------------------------------------------------------------------------
  // SECTION 14: List Models Method
  // --------------------------------------------------------------------------
  console.log("\n--- SECTION 14: List Models Method ---");
  const listMockClient = {
    models: {
      list: async () => {
        return (async function* () {
          yield { name: "models/gemini-2.5-flash" };
          yield { name: "models/gemini-2.5-pro" };
        })();
      },
    },
  };

  const listProvider = new GeminiProvider({
    apiKey: "test-key",
    model: "gemini-2.5-flash",
    client: listMockClient,
  });

  const modelList = await listProvider.listModels();
  assert(modelList.length === 2, "Returned 2 models");
  assert(modelList[0] === "models/gemini-2.5-flash", "Contains gemini-2.5-flash");
  assert(modelList[1] === "models/gemini-2.5-pro", "Contains gemini-2.5-pro");

  // --------------------------------------------------------------------------
  // SECTION 15: liveGeminiSmoke.ts Pre-flight Safety Refusal Checks
  // --------------------------------------------------------------------------
  console.log("\n--- SECTION 15: liveGeminiSmoke.ts Safety Refusals ---");
  const smokeScriptPath = path.resolve("server/scripts/liveGeminiSmoke.ts");

  // Refusal 1: Missing LIVE_GEMINI_SMOKE=1
  let missingLiveFlagRefused = false;
  try {
    execSync(`npx tsx ${smokeScriptPath}`, {
      env: { ...process.env, LIVE_GEMINI_SMOKE: "0" },
      stdio: "pipe",
    });
  } catch (err: any) {
    missingLiveFlagRefused = err.status === 1 && err.stderr.toString().includes("LIVE_GEMINI_SMOKE=1 must be set");
  }
  assert(missingLiveFlagRefused, "liveGeminiSmoke.ts refuses execution when LIVE_GEMINI_SMOKE!=1");

  // Refusal 2: Production environment
  let prodEnvRefused = false;
  try {
    execSync(`npx tsx ${smokeScriptPath}`, {
      env: { ...process.env, LIVE_GEMINI_SMOKE: "1", NODE_ENV: "production" },
      stdio: "pipe",
    });
  } catch (err: any) {
    prodEnvRefused = err.status === 1 && err.stderr.toString().includes("NODE_ENV must be 'development'");
  }
  assert(prodEnvRefused, "liveGeminiSmoke.ts refuses execution when NODE_ENV is production");

  // Refusal 3: Pointing DATABASE_PATH at dev DB
  let devDbRefused = false;
  try {
    execSync(`npx tsx ${smokeScriptPath}`, {
      env: {
        ...process.env,
        LIVE_GEMINI_SMOKE: "1",
        NODE_ENV: "development",
        AI_DEV_SYNTHETIC_DATA: "true",
        AI_ENABLED: "true",
        DATABASE_PATH: path.resolve("server/data/nutronics.sqlite"),
      },
      stdio: "pipe",
    });
  } catch (err: any) {
    devDbRefused = err.status === 1 && err.stderr.toString().includes("Refusing to run against primary dev database");
  }
  assert(devDbRefused, "liveGeminiSmoke.ts refuses execution against server/data/nutronics.sqlite");

  // Refusal 4: Non-demo user
  let nonDemoUserRefused = false;
  try {
    execSync(`npx tsx ${smokeScriptPath}`, {
      env: {
        ...process.env,
        LIVE_GEMINI_SMOKE: "1",
        NODE_ENV: "development",
        AI_DEV_SYNTHETIC_DATA: "true",
        AI_ENABLED: "true",
        SMOKE_USER: "user-4dd0c550-128a-40a8-b6ff-191a26d70a44",
      },
      stdio: "pipe",
    });
  } catch (err: any) {
    nonDemoUserRefused = err.status === 1 && err.stderr.toString().includes("not an allowed demo patient");
  }
  assert(nonDemoUserRefused, "liveGeminiSmoke.ts refuses execution for non-demo users");

  console.log(`\n=======================================================`);
  console.log(`✓ ALL 1c-iii GEMINI PROVIDER TESTS PASSED (${assertCount} ASSERTIONS)`);
  console.log(`=======================================================`);
}

runTests().catch((err) => {
  console.error("Test execution failed:", err);
  process.exit(1);
});
