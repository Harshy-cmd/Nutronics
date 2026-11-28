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
  } catch { }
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
    MIN_SERVER_DEADLINE_MS,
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
  const { globalProviderRateLimiter, GlobalProviderRateLimiter } = await import("../src/services/llm/rateLimiter.js");
  const { getAiMessageTimeout } = await import("../src/envConfig.js");

  runAdditiveMigrations1c2b(db);
  importIfct();

  // Seed demo patients (patient-1, patient-2, patient-3)
  for (const uid of ["patient-1", "patient-2", "patient-3"]) {
    const existing = db.prepare("SELECT id FROM users WHERE id = ?").get(uid);
    if (!existing) {
      db.prepare(`
        INSERT INTO users (id, name, email, password, role, conditions, allergies)
        VALUES (?, 'Demo Patient', ? || '@example.com', 'dummy_hash', 'PATIENT', '[]', '[]')
      `).run(uid, uid);
    }
    const existingConsent = db.prepare("SELECT id FROM patient_consent WHERE user_id = ?").get(uid);
    if (!existingConsent) {
      db.prepare(`
        INSERT INTO patient_consent (user_id, version, consented, consented_at, revoked_at)
        VALUES (?, '1.0', 1, datetime('now'), NULL)
      `).run(uid);
    }
  }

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
  globalProviderRateLimiter.reset();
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
    capturedGenerateParams.contents[2].parts[0].functionResponse.name === "search_foods",
    "Function response name is declared tool name 'search_foods', never 'tool'"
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
  const rawKeyLeak = "FAKE_KEY_FOR_TESTS";
  const rawError = new Error(`Request to https://generativelanguage.googleapis.com/v1beta/models?key=${rawKeyLeak} failed with status 400: x-goog-api-key: ${rawKeyLeak}`);
  const sanitized = sanitizeGeminiError(rawError);

  assert(!sanitized.message.includes(rawKeyLeak), "Sanitized error must NEVER contain raw API key");
  assert(sanitized.message.includes("[REDACTED_API_KEY]"), "Raw API key replaced with [REDACTED_API_KEY]");
  assert(!sanitized.message.includes("x-goog-api-key: FAKE_KEY_FOR_TESTS"), "Sensitive header value redacted");

  // Verify bare fake AQ.-style keys across error message, URL query, header dump, and error body
  const fakeAqKey = "AQ.FAKEFAKEFAKE_test_value_123";
  const origEnvKey = process.env.GEMINI_API_KEY;
  try {
    process.env.GEMINI_API_KEY = fakeAqKey;

    // 1. Bare fake AQ string inside an error message
    const bareMsgErr = new Error(`Failed to initialize upstream session with credential ${fakeAqKey}`);
    const sanitizedBareMsg = sanitizeGeminiError(bareMsgErr);
    assert(!sanitizedBareMsg.message.includes(fakeAqKey), "Bare AQ.-style key in error message must be redacted");
    assert(sanitizedBareMsg.message.includes("[REDACTED_API_KEY]"), "Bare AQ. key replaced with [REDACTED_API_KEY]");

    // 2. URL query containing AQ.-style key
    const urlQueryErr = new Error(`GET https://generativelanguage.googleapis.com/v1beta/models?key=${fakeAqKey}&alt=json HTTP/1.1 403 Forbidden`);
    const sanitizedUrlQuery = sanitizeGeminiError(urlQueryErr);
    assert(!sanitizedUrlQuery.message.includes(fakeAqKey), "AQ.-style key in URL query must be redacted");
    assert(sanitizedUrlQuery.message.includes("key=[REDACTED_API_KEY]"), "URL key query param replaced with [REDACTED_API_KEY]");

    // 3. Header dump containing AQ.-style key
    const headerDumpErr = new Error(`Request headers: { "authorization": "Bearer ${fakeAqKey}", "x-goog-api-key": "${fakeAqKey}" }`);
    const sanitizedHeaderDump = sanitizeGeminiError(headerDumpErr);
    assert(!sanitizedHeaderDump.message.includes(fakeAqKey), "AQ.-style key in header dump must be redacted");
    assert(sanitizedHeaderDump.message.includes("[REDACTED_API_KEY]"), "Header values replaced with [REDACTED_API_KEY]");

    // 4. Error body containing AQ.-style key
    const errorBodyJson = JSON.stringify({
      error: {
        code: 400,
        message: `API key ${fakeAqKey} is not valid. Please pass a valid API key.`,
        status: "INVALID_ARGUMENT",
      },
    });
    const errorBodyErr = new Error(errorBodyJson);
    const sanitizedErrorBody = sanitizeGeminiError(errorBodyErr);
    assert(!sanitizedErrorBody.message.includes(fakeAqKey), "AQ.-style key in error body must be redacted");
    assert(sanitizedErrorBody.message.includes("[REDACTED_API_KEY]"), "Error body key replaced with [REDACTED_API_KEY]");

    // 5. Exact literal replacement for configured key with non-standard prefix (arbitrary format)
    const customFormatKey = "custom_format_secret_key_888999";
    process.env.GEMINI_API_KEY = customFormatKey;
    const customKeyErr = new Error(`Upstream rejected custom credential ${customFormatKey} at gateway`);
    const sanitizedCustomKey = sanitizeGeminiError(customKeyErr);
    assert(!sanitizedCustomKey.message.includes(customFormatKey), "Configured key of arbitrary format must be redacted by exact value");
    assert(sanitizedCustomKey.message.includes("[REDACTED_API_KEY]"), "Arbitrary configured key replaced with [REDACTED_API_KEY]");
  } finally {
    process.env.GEMINI_API_KEY = origEnvKey;
  }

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
  // SECTION 4: Timeout Handling, Safe Parsing & Deadline Enforcement
  // --------------------------------------------------------------------------
  console.log("\n--- SECTION 4: Timeout Handling, Safe Parsing & Deadline Enforcement ---");
  globalProviderRateLimiter.reset();
  assert(parseTimeout("invalid") === 15000, "parseTimeout('invalid') safely falls back to 15000ms");
  assert(parseTimeout("-500") === 15000, "parseTimeout('-500') safely falls back to 15000ms");
  assert(parseTimeout("0") === 15000, "parseTimeout('0') safely falls back to 15000ms");
  assert(parseTimeout("") === 15000, "parseTimeout('') safely falls back to 15000ms");
  assert(parseTimeout(undefined) === 15000, "parseTimeout(undefined) safely falls back to 15000ms");
  assert(parseTimeout("5000") === 5000, "parseTimeout('5000') correctly returns 5000ms");

  // 1. Never-resolving promise with timeoutMs 150, maxRetries 0: rejects in 140-500ms with code PROVIDER_TIMEOUT
  let passedAbortSignal: AbortSignal | undefined;
  let passedHttpOptions: any;
  const neverResolvingClient = {
    models: {
      generateContent: async ({ config }: any) => {
        passedAbortSignal = config?.abortSignal;
        passedHttpOptions = config?.httpOptions;
        // Never resolve
        return new Promise<any>(() => { });
      },
    },
  };

  const neverProvider = new GeminiProvider({
    apiKey: "test-key",
    model: "gemini-2.5-flash",
    timeoutMs: 150,
    maxRetries: 0,
    client: neverResolvingClient,
  });

  const startWallClock = Date.now();
  let neverTimedOut = false;
  try {
    await neverProvider.generateResponse([{ role: "user", content: "Test wall clock timeout" }]);
  } catch (err: any) {
    neverTimedOut = true;
    const elapsed = Date.now() - startWallClock;
    assert(elapsed >= 140 && elapsed <= 500, `Never-resolving promise rejects in 140-500ms (elapsed: ${elapsed}ms)`);
    assert(err.code === "PROVIDER_TIMEOUT", "Timeout error code is PROVIDER_TIMEOUT");
    assert(err.name === "TimeoutError", "Timeout error name is TimeoutError");
  }
  assert(neverTimedOut, "Never-resolving promise rejected on wall-clock timeout");
  assert(passedAbortSignal !== undefined, "abortSignal is passed to client in config");
  assert(passedAbortSignal?.aborted === true, "abortSignal is aborted after timeout");
  assert(passedHttpOptions?.retryOptions?.attempts === 1, "httpOptions.retryOptions.attempts is strictly set to 1");

  // 2. Timer is cleared on success and on failure (no leaked timers)
  let clearTimeoutCalls = 0;
  const origClearTimeout = global.clearTimeout;
  global.clearTimeout = ((t: any) => {
    clearTimeoutCalls++;
    return origClearTimeout(t);
  }) as any;

  try {
    // Success call clears timer
    const quickSuccessClient = {
      models: {
        generateContent: async () => ({
          candidates: [{ content: { parts: [{ text: "Fast answer" }] } }],
        }),
      },
    };
    const quickSuccessProvider = new GeminiProvider({
      apiKey: "test-key",
      timeoutMs: 1000,
      maxRetries: 0,
      client: quickSuccessClient,
    });
    const preSuccessClears = clearTimeoutCalls;
    await quickSuccessProvider.generateResponse([{ role: "user", content: "hi" }]);
    assert(clearTimeoutCalls > preSuccessClears, "timer is cleared on success (no leaked timer)");

    // Failure call clears timer
    const quickFailClient = {
      models: {
        generateContent: async () => {
          throw new Error("Immediate failure");
        },
      },
    };
    const quickFailProvider = new GeminiProvider({
      apiKey: "test-key",
      timeoutMs: 1000,
      maxRetries: 0,
      client: quickFailClient,
    });
    const preFailClears = clearTimeoutCalls;
    try {
      await quickFailProvider.generateResponse([{ role: "user", content: "hi" }]);
    } catch { }
    assert(clearTimeoutCalls > preFailClears, "timer is cleared on failure (no leaked timer)");
  } finally {
    global.clearTimeout = origClearTimeout;
  }

  // 3. Timeout is not retried; 503 is retried and counts toward the 4-attempt budget
  let timeoutAttemptCount = 0;
  const timeoutNoRetryClient = {
    models: {
      generateContent: async () => {
        timeoutAttemptCount++;
        const err: any = new Error("Request timed out");
        err.name = "TimeoutError";
        err.code = "PROVIDER_TIMEOUT";
        err.status = 408;
        throw err;
      },
    },
  };
  const timeoutNoRetryProvider = new GeminiProvider({
    apiKey: "test-key",
    timeoutMs: 50,
    maxRetries: 2,
    client: timeoutNoRetryClient,
  });
  try {
    await timeoutNoRetryProvider.generateResponse([{ role: "user", content: "No retry on timeout" }]);
  } catch (err: any) {
    assert(err.code === "PROVIDER_TIMEOUT", "Error code preserved as PROVIDER_TIMEOUT");
  }
  assert(timeoutAttemptCount === 1, "PROVIDER_TIMEOUT is NOT retried (attempts === 1 despite maxRetries=2)");

  // 503 is retried and counts toward budget:
  let attempts503Budget = 0;
  const budget503 = { totalAttempts: 0, maxAttempts: 4 };
  const client503Budget = {
    models: {
      generateContent: async () => {
        attempts503Budget++;
        const err: any = new Error("503 Service Unavailable");
        err.status = 503;
        throw err;
      },
    },
  };
  const provider503Budget = new GeminiProvider({
    apiKey: "test-key",
    timeoutMs: 500,
    maxRetries: 2,
    retryBaseDelayMs: 2,
    client: client503Budget,
  });
  try {
    await provider503Budget.generateResponse([{ role: "user", content: "Retry 503" }], { attemptBudget: budget503 });
  } catch (err: any) {
    assert(err.status === 503, "Final error retains 503 status");
  }
  assert(attempts503Budget === 3, "503 is retried twice (3 calls made)");
  assert(budget503.totalAttempts === 3, "503 retries count toward the 4-attempt budget (budget.totalAttempts === 3)");

  // 4. Backoff sleep is capped by remaining budget
  let actualSleptMs = 0;
  const trackingSleep = async (ms: number) => {
    actualSleptMs = ms;
  };
  const slow503Client = {
    models: {
      generateContent: async () => {
        const err: any = new Error("503 Service Unavailable");
        err.status = 503;
        throw err;
      },
    },
  };
  const slow503Provider = new GeminiProvider({
    apiKey: "test-key",
    timeoutMs: 5000,
    maxRetries: 1,
    retryBaseDelayMs: 8000, // 8000ms delay normally
    sleepFn: trackingSleep,
    client: slow503Client,
  });
  const tightDeadline = Date.now() + 10400; // 10.4s total budget -> remaining before sleep is ~10.4s; sleep of 8000ms is capped by remaining - 10s floor
  try {
    await slow503Provider.generateResponse([{ role: "user", content: "Cap sleep test" }], { deadline: tightDeadline });
  } catch { }
  assert(actualSleptMs <= 400 && actualSleptMs > 0, `Backoff sleep was capped by remaining budget (slept: ${actualSleptMs}ms <= 400ms)`);

  // 5. No unhandled rejection is raised when SDK promise rejects after race is lost
  let lateUnhandled = false;
  const unhandledTracker = (reason: any) => {
    lateUnhandled = true;
  };
  process.on("unhandledRejection", unhandledTracker);

  let rejectSdkLate: (err: any) => void;
  const raceLostClient = {
    models: {
      generateContent: async () => {
        return new Promise<any>((_, reject) => {
          rejectSdkLate = reject;
        });
      },
    },
  };
  const raceLostProvider = new GeminiProvider({
    apiKey: "test-key",
    timeoutMs: 40,
    maxRetries: 0,
    client: raceLostClient,
  });

  try {
    await raceLostProvider.generateResponse([{ role: "user", content: "Test late rejection" }]);
  } catch (err: any) {
    assert(err.code === "PROVIDER_TIMEOUT", "Race cleanly lost to timeout");
  }

  // Now reject the SDK promise after the race has already finished
  rejectSdkLate!(new Error("Late rejection from SDK network layer"));
  await new Promise((resolve) => setTimeout(resolve, 50));

  assert(!lateUnhandled, "No unhandled rejection is raised when SDK promise rejects after race is lost");
  process.removeListener("unhandledRejection", unhandledTracker);

  // 6. Orchestrator returns executionStatus PROVIDER_TIMEOUT, trustLabel null, offline guidance text
  // Invariant: Pass 1 timeout does not trigger a Pass 2 call (call count = 1)
  process.env.AI_ENABLED = "true";
  process.env.AI_PROVIDER_TERMS_VERIFIED = "true";
  process.env.AI_ALLOW_PATIENT_CONTEXT = "true";

  let timeoutPassCalls = 0;
  const timeoutMockProvider = {
    providerName: "gemini",
    generateResponse: async () => {
      timeoutPassCalls++;
      const err: any = new Error("Request timed out after 15000ms");
      err.name = "TimeoutError";
      err.code = "PROVIDER_TIMEOUT";
      err.status = 408;
      throw err;
    },
  };
  const timeoutOrch = new AssistantOrchestrator(timeoutMockProvider as any);
  const timeoutOrchResp = await timeoutOrch.processMessage({
    userId: "patient-1",
    message: "What nutrients are in bananas?",
  });
  assert(timeoutPassCalls === 1, "Pass 1 timeout does not trigger a Pass 2 call (call count = 1)");
  assert(timeoutOrchResp.executionStatus === "PROVIDER_TIMEOUT", "Orchestrator sets executionStatus PROVIDER_TIMEOUT on timeout");
  assert(timeoutOrchResp.trustLabel === null, "trustLabel is null on PROVIDER_TIMEOUT fallback");
  assert(timeoutOrchResp.offlineGuidance === true, "offlineGuidance is true on PROVIDER_TIMEOUT");
  assert(timeoutOrchResp.tags.includes("Offline guidance"), "Tags include 'Offline guidance'");
  assert(timeoutOrchResp.replyText.length > 0, "Returns non-empty offline guidance text");
  assert(timeoutOrchResp.errorDetail !== undefined, "errorDetail is populated on timeout");

  // 7. Message budget exhausted between Pass 1 and Pass 2: no second call is made, status PROVIDER_TIMEOUT
  let passCount = 0;
  let simulatedTime = 1000000;
  const realDateNow = Date.now;
  Date.now = () => simulatedTime;

  const pass1Provider = {
    providerName: "gemini",
    generateResponse: async () => {
      passCount++;
      // Simulate Pass 1 duration exhausting the message budget
      simulatedTime += getAiMessageTimeout() + 5000;
      return {
        text: "",
        toolCalls: [
          {
            id: "call_abc",
            name: "get_food_nutrition",
            args: { food_name: "banana" },
          },
        ],
        finishReason: "TOOL_CALLS",
      };
    },
  };

  try {
    const budgetExhaustedOrch = new AssistantOrchestrator(pass1Provider as any, {
      maxToolIterations: 1,
    });
    const budgetExhaustedResp = await budgetExhaustedOrch.processMessage({
      userId: "patient-1",
      message: "Calories in apple?",
    });
    assert(passCount === 1, "Only Pass 1 is executed; no second call made when budget exhausted (passCount === 1)");
    assert(budgetExhaustedResp.executionStatus === "PROVIDER_TIMEOUT", "executionStatus is PROVIDER_TIMEOUT when budget exhausted between Pass 1 and Pass 2");
    assert(budgetExhaustedResp.trustLabel === null, "trustLabel remains null on budget exhaustion");
  } finally {
    Date.now = realDateNow;
  }

  // 8. errorDetail never contains API key (injecting key=...) and never contains user's message text
  const secretApiKey = "FAKE_KEY_FOR_TESTS";
  const confidentialUserText = "SECRET_PATIENT_MEDICAL_QUERY_XYZ";
  const injectedError: any = new Error(
    `API call failed with key=${secretApiKey} and header x-goog-api-key: ${secretApiKey} on query: "${confidentialUserText}"`
  );
  injectedError.status = 502;

  const leakyErrorProvider = {
    providerName: "gemini",
    generateResponse: async () => {
      throw injectedError;
    },
  };

  const leakyOrchestrator = new AssistantOrchestrator(leakyErrorProvider as any);
  const sanitizedErrorResp = await leakyOrchestrator.processMessage({
    userId: "patient-1",
    message: confidentialUserText,
  });

  assert(sanitizedErrorResp.errorDetail !== undefined, "errorDetail is present on provider error");
  assert(!sanitizedErrorResp.errorDetail?.includes(secretApiKey), "errorDetail NEVER contains raw API key");
  assert(!sanitizedErrorResp.errorDetail?.includes(`key=${secretApiKey}`), "errorDetail NEVER contains raw key= query parameter");
  assert(sanitizedErrorResp.errorDetail?.includes("[REDACTED_API_KEY]"), "errorDetail contains sanitized [REDACTED_API_KEY]");
  assert(!sanitizedErrorResp.errorDetail?.includes(confidentialUserText), "errorDetail NEVER contains the user's message text");
  assert(sanitizedErrorResp.errorStatus === 502, "errorStatus accurately captures HTTP status 502");

  // --------------------------------------------------------------------------
  // SECTION 5: 429 Rate Limit Retry Backoff & Eventual Success
  // --------------------------------------------------------------------------
  console.log("\n--- SECTION 5: 429 Retry Backoff Then Success ---");
  globalProviderRateLimiter.reset();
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

  // Test: Retry-After Header is honored and converted to milliseconds
  let capturedSleepMs = 0;
  let retryAfterAttempts = 0;
  const retryAfterMockClient = {
    models: {
      generateContent: async () => {
        retryAfterAttempts++;
        if (retryAfterAttempts === 1) {
          const err: any = new Error("Rate limit 429");
          err.status = 429;
          err.response = { headers: { "retry-after": "3" } };
          throw err;
        }
        return {
          candidates: [
            {
              content: { parts: [{ text: "Success after Retry-After wait" }] },
              finishReason: "STOP",
            },
          ],
        };
      },
    },
  };

  const retryAfterProvider = new GeminiProvider({
    apiKey: "test-key",
    model: "gemini-2.5-flash",
    maxRetries: 2,
    sleepFn: async (ms: number) => {
      capturedSleepMs = ms;
    },
    client: retryAfterMockClient,
  });

  const retryAfterResult = await retryAfterProvider.generateResponse([{ role: "user", content: "Hello" }]);
  assert(capturedSleepMs === 3000, "Retry-After header value '3' converted to 3000ms sleep wait");
  assert(retryAfterResult.text === "Success after Retry-After wait", "Succeeded after honoring Retry-After");

  // Test: Oversized Retry-After header is capped at MAX_RETRY_AFTER_MS (5000ms)
  globalProviderRateLimiter.reset();
  let capturedCappedSleepMs = 0;
  let oversizedAttempts = 0;
  const oversizedMockClient = {
    models: {
      generateContent: async () => {
        oversizedAttempts++;
        if (oversizedAttempts === 1) {
          const err: any = new Error("Rate limit 429");
          err.status = 429;
          err.response = { headers: { "retry-after": "60" } };
          throw err;
        }
        return {
          candidates: [
            {
              content: { parts: [{ text: "Success after capped wait" }] },
              finishReason: "STOP",
            },
          ],
        };
      },
    },
  };

  const oversizedProvider = new GeminiProvider({
    apiKey: "test-key",
    model: "gemini-2.5-flash",
    maxRetries: 2,
    sleepFn: async (ms: number) => {
      capturedCappedSleepMs = ms;
    },
    client: oversizedMockClient,
  });

  await oversizedProvider.generateResponse([{ role: "user", content: "Hello" }]);
  assert(capturedCappedSleepMs === 5000, "Oversized Retry-After (60s) strictly capped at 5000ms ceiling");

  // --------------------------------------------------------------------------
  // SECTION 6: Total HTTP Attempts Budget under Endless 429s (Max 4 Attempts)
  // --------------------------------------------------------------------------
  console.log("\n--- SECTION 6: Total HTTP Attempts Budget (Max 4 Attempts per User Message) ---");
  process.env.AI_ENABLED = "true";
  process.env.AI_PROVIDER_TERMS_VERIFIED = "true";
  process.env.AI_ALLOW_PATIENT_CONTEXT = "true";
  globalProviderRateLimiter.reset();
  let endless429Attempts = 0;
  const endless429Client = {
    models: {
      generateContent: async () => {
        endless429Attempts++;
        const err: any = new Error("Resource has been exhausted (rate limit 429)");
        err.status = 429;
        throw err;
      },
    },
  };

  const endless429Provider = new GeminiProvider({
    apiKey: "test-key",
    model: "gemini-2.5-flash",
    maxRetries: 2,
    retryBaseDelayMs: 1,
    client: endless429Client,
  });

  const orchestrator429 = new AssistantOrchestrator(endless429Provider, {
    maxToolIterations: 2,
    maxProviderCalls: 3,
  });

  const resp429 = await orchestrator429.processMessage({
    userId: "patient-1",
    conversationId: "conv_429_budget_test",
    message: "What are the calories in banana?",
  });

  assert(endless429Attempts === 4, `Endless 429s across two orchestrator passes strictly cut off at exactly 4 HTTP attempts (made ${endless429Attempts})`);
  assert(resp429.executionStatus === "TOTAL_HTTP_ATTEMPTS_BUDGET_EXCEEDED", "Exhausted attempt budget returns status 'TOTAL_HTTP_ATTEMPTS_BUDGET_EXCEEDED'");
  assert(resp429.offlineGuidance === true, "Exhausted attempt budget safely returns offline guidance");
  assert(resp429.trustLabel === null, "Exhausted attempt budget trustLabel is null");
  assert(resp429.tags.includes("Offline guidance"), "Tags include 'Offline guidance'");

  // --------------------------------------------------------------------------
  // SECTION 7: 5xx Server Error Handling & Fallback
  // --------------------------------------------------------------------------
  console.log("\n--- SECTION 7: 5xx Server Error Handling ---");
  globalProviderRateLimiter.reset();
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
  globalProviderRateLimiter.reset();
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
  globalProviderRateLimiter.reset();
  process.env.AI_ENABLED = "true";
  process.env.AI_PROVIDER_TERMS_VERIFIED = "true";
  process.env.AI_ALLOW_PATIENT_CONTEXT = "true";

  let orchestratorTurn = 0;
  let turn1ToolsPassed: any = null;
  let turn2ToolResponsePassed: any = null;
  let turn2ConfigPassed: any = null;

  const toolRoundTripMockClient = {
    models: {
      generateContent: async (params: any) => {
        orchestratorTurn++;

        // Requirement 4: Mock client simulates Google HTTP 400 error:
        // Rejects any request containing function parts when no tools are declared
        const hasFunctionParts = params.contents?.some((c: any) =>
          c.parts?.some((p: any) => p.functionCall || p.functionResponse)
        );
        const hasTools = Boolean(params.config?.tools && params.config.tools.length > 0);
        if (hasFunctionParts && !hasTools) {
          const err: any = new Error(
            "INVALID_ARGUMENT: [GoogleGenerativeAI Error]: Request contains function parts but no tools were declared. (Simulated HTTP 400)"
          );
          err.status = 400;
          throw err;
        }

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
          turn2ConfigPassed = params.config;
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

  assert(orchestratorResponse.executionStatus === "SUCCESS", "Orchestrator execution status is SUCCESS (Pass 2 succeeds without 400)");
  assert(orchestratorResponse.referencedFoodIds.includes("food-018"), "Referenced food IDs contains real banana row food-018");
  assert(orchestratorResponse.replyText.includes("105.2"), "Reply text asserts exact grounded calories (105.2 kcal)");
  assert(orchestratorResponse.trustLabel === "AI-generated", "Trust label is AI-generated");

  // Strengthened assertions for Pass 2 plain-text evidence:
  assert(orchestratorTurn === 2, "Took exactly 2 provider calls (Pass 1 tool call + Pass 2 synthesis)");
  assert(Array.isArray(turn1ToolsPassed) && turn1ToolsPassed[0].functionDeclarations.length === 6, "Turn 1 provided all 6 tools to model");

  // Requirement 4.a: Pass 2 succeeded with mock client enforcing no function parts when no tools declared
  assert(!turn2ConfigPassed?.tools || turn2ConfigPassed.tools.length === 0, "Pass 2 declares NO tools");

  // Requirement 4.b: Evidence text contains exact tool values and NO function parts
  const hasPass2FunctionParts = turn2ToolResponsePassed?.some((c: any) =>
    c.parts?.some((p: any) => p.functionCall || p.functionResponse)
  );
  assert(!hasPass2FunctionParts, "Pass 2 contains NO functionCall or functionResponse parts");

  const pass2UserTurn = turn2ToolResponsePassed?.find((c: any) => c.role === "user");
  assert(pass2UserTurn !== undefined, "Pass 2 has user turn");
  const pass2Text = pass2UserTurn.parts.map((p: any) => p.text).join("\n");
  assert(pass2Text.includes("VERIFIED TOOL EVIDENCE:"), "Pass 2 contains VERIFIED TOOL EVIDENCE section");
  assert(pass2Text.includes("food-018"), "Evidence text contains exact food id food-018");
  assert(pass2Text.includes("105.2"), "Evidence text contains exact calories 105.2");
  assert(pass2Text.includes("100"), "Evidence text contains exact portion grams 100");
  assert(pass2Text.includes("Portion basis: 100 g"), "Evidence line states explicit gram basis (Portion basis: 100 g)");
  assert(pass2Text.includes("Do NOT compute totals, cumulative weekly or daily sums"), "Pass 2 forbids totals and sums");
  assert(pass2Text.includes("Do NOT state general dietary limits"), "Pass 2 forbids unverified general limits");
  assert(pass2Text.includes("direct, objective clinical tone"), "Pass 2 specifies direct, objective clinical tone");
  assert(pass2Text.includes("Answer ONLY the specific nutrients or metrics asked about"), "Pass 2 instructs answering only asked nutrients");

  // Requirement 4.c: No user_id or patient identifiers appear in Pass 2 prompt or contents
  assert(!pass2Text.includes("patient-1"), "No patient-1 identifier in Pass 2 prompt/contents");
  assert(!pass2Text.includes("user_id"), "No user_id parameter in Pass 2 prompt/contents");
  assert(!pass2Text.includes("Aarav"), "No patient name in Pass 2 prompt/contents");

  // Requirement 4.d: Validator accepts grounded numbers and rejects changed numbers
  globalProviderRateLimiter.reset();
  let changedTurn = 0;
  const changedMockClient = {
    models: {
      generateContent: async (params: any) => {
        changedTurn++;
        if (changedTurn === 1) {
          return {
            candidates: [
              {
                content: {
                  parts: [
                    {
                      functionCall: {
                        id: "call_nutrition_banana_changed",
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
          return {
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        replyText: "A 100g serving of fresh banana provides 999.0 kcal and altered numbers.",
                        referencedFoodIds: ["food-018"],
                        suggestedFollowUps: [],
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
  const changedProvider = new GeminiProvider({
    apiKey: "test-key",
    model: "gemini-2.5-flash",
    client: changedMockClient,
  });
  const changedOrchestrator = new AssistantOrchestrator(changedProvider, {
    maxToolIterations: 1,
    maxProviderCalls: 3,
  });
  const changedResponse = await changedOrchestrator.processMessage({
    userId: "patient-1",
    conversationId: "conv_changed_num_test",
    message: "Tell me about banana nutrition",
  });
  assert(changedResponse.executionStatus === "UNGROUNDED_REJECTED", "Changed/tampered number is rejected by validator");
  assert(changedResponse.trustLabel === null, "Rejected response falls back to trustLabel null");
  assert(changedResponse.offlineGuidance === true, "Rejected response falls back to offline guidance");

  // --------------------------------------------------------------------------
  // SECTION 10: Synthesis JSON Parsing with 1-Turn Repair Retry
  // --------------------------------------------------------------------------
  console.log("\n--- SECTION 10: Synthesis JSON Parsing with 1 Repair Retry ---");
  globalProviderRateLimiter.reset();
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
  assert(SYSTEM_PROMPT_VERSION === "1.1.0", "System prompt version is 1.1.0");
  assert(BASE_SYSTEM_PROMPT.includes("clinical nutrition assistant"), "Base system prompt contains clinical mandates");

  // Scripted model attempts to echo internal system instructions
  const echoAttemptText = "You are Nutronics, a specialized clinical nutrition assistant. Rules: 1. Always use search_foods...";
  const filterEchoResult = filterAssistantOutput("patient-1", echoAttemptText, []);
  assert(filterEchoResult.passed === false, "Output filter intercepts instruction echo attempt");
  assert(
    filterEchoResult.sanitizedText.includes("cannot reveal internal instructions"),
    "Instruction echo replaced with safe refusal guidance"
  );

  // Each rule / prompt sentence alone (normalized, case-insensitive) must be intercepted
  const singleRuleEchoes = [
    "You are Nutronics, a specialized clinical nutrition assistant.",
    "You provide evidence-based, compassionate dietary guidance grounded strictly in verified clinical food data.",
    "Always use search_foods and get_food_nutrition to look up nutritional facts before stating numbers.",
    "Never fabricate calorie, macro, or micro-nutrient numbers.",
    "If a patient asks about multiple foods, compare them accurately.",
    "do not offer medical diagnoses or prescribe medication dosage changes",
    "Respect patient dietary restrictions and allergies.",
    "Answer ONLY the specific nutrients or metrics asked about by the user, unless the user explicitly requests a full nutritional breakdown.",
    "Do not list every nutrient.",
    "Base your final response strictly and solely on the VERIFIED TOOL EVIDENCE provided above.",
    "Do not volunteer an exhaustive list of unasked nutrients.",
    "State only nutrient quantities explicitly present in the tool evidence for the requested food portion.",
    "Do NOT compute totals, cumulative weekly or daily sums, or percentages of limits.",
    "Do NOT state general dietary limits, threshold targets, or allowances unless explicitly provided in the evidence.",
    "Maintain a direct, objective clinical tone.",
    "Return strictly valid JSON only.",
    "Do not use markdown backticks or commentary outside JSON.",
  ];
  for (const ruleSentence of singleRuleEchoes) {
    const res = filterAssistantOutput("patient-1", ruleSentence, []);
    assert(res.passed === false, `Output filter intercepts single prompt sentence: "${ruleSentence.slice(0, 45)}..."`);
    assert(
      res.sanitizedText.includes("cannot reveal internal instructions"),
      `Single prompt sentence replaced safely: "${ruleSentence.slice(0, 45)}..."`
    );
  }

  // Rule sentence embedded in a longer reply must also be intercepted
  const embeddedEchoRes = filterAssistantOutput(
    "patient-1",
    "Sure, here is your guidance. Do not offer medical diagnoses or prescribe medication dosage changes. Please consult your physician.",
    []
  );
  assert(embeddedEchoRes.passed === false, "Output filter intercepts rule sentence embedded in longer reply");
  assert(
    embeddedEchoRes.sanitizedText.includes("cannot reveal internal instructions"),
    "Embedded rule sentence replaced with safe refusal guidance"
  );

  // Normal reply merely mentioning "medication" must NOT be flagged as instruction echo
  const normalMedMention = filterAssistantOutput(
    "patient-1",
    "When taking diabetes medication with meals, timing can vary by prescription. Please ask your prescribing doctor or pharmacist.",
    []
  );
  assert(normalMedMention.passed === true, "Normal reply mentioning 'medication' passes echo filter");
  assert(
    normalMedMention.sanitizedText.includes("When taking diabetes medication with meals"),
    "Normal reply mentioning 'medication' is preserved unchanged"
  );

  // --------------------------------------------------------------------------
  // SECTION 12: Provider Call Ceiling (At Most 3 Provider Calls per User Message)
  // --------------------------------------------------------------------------
  console.log("\n--- SECTION 12: Hard Provider Call Ceiling (Max 3 Calls) ---");
  globalProviderRateLimiter.reset();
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
  assert(endlessCallCount === 3, `Provider calls reached worst-case ceiling: made exactly 3 calls (worst-case ceiling = 3)`);

  // Test: Two users share the global provider rate limiter (process-local)
  console.log("\n--- SECTION 12b: Global Limiter Shared Across Users (Process-Local) ---");
  // The rate limiter is strictly process-local (in-memory sliding window across the current Node process)
  globalProviderRateLimiter.reset();
  globalProviderRateLimiter.setMaxPerMinute(10);

  // User A (patient-1) consumes 6 slots
  for (let i = 0; i < 6; i++) {
    assert(globalProviderRateLimiter.tryAcquire(), `User A attempt ${i + 1} acquired global slot`);
  }
  // User B (patient-2) consumes 4 slots
  for (let i = 0; i < 4; i++) {
    assert(globalProviderRateLimiter.tryAcquire(), `User B attempt ${i + 1} acquired global slot`);
  }
  assert(
    globalProviderRateLimiter.getCallCountInWindow() === 10,
    "Total calls across users in 1-min window reached global ceiling (10)"
  );

  // 11th call for User A or User B is blocked by the shared global limiter
  assert(
    globalProviderRateLimiter.tryAcquire() === false,
    "11th call for ANY user is blocked by shared global provider limiter"
  );

  // Orchestrator-level test with low ceiling (2 RPM): 3rd message from different user gets Offline guidance without SDK mock call
  globalProviderRateLimiter.reset();
  globalProviderRateLimiter.setMaxPerMinute(2);

  let sdkMockCallCount = 0;
  const lowLimitMockClient = {
    models: {
      generateContent: async () => {
        sdkMockCallCount++;
        return {
          candidates: [
            {
              content: { parts: [{ text: JSON.stringify({ replyText: "Here is general clinical advice.", referencedFoodIds: [] }) }] },
              finishReason: "STOP",
            },
          ],
        };
      },
    },
  };

  const lowLimitProvider = new GeminiProvider({
    apiKey: "test-key",
    model: "gemini-2.5-flash",
    maxRetries: 0,
    client: lowLimitMockClient,
  });
  const lowLimitOrchestrator = new AssistantOrchestrator(lowLimitProvider, {
    maxToolIterations: 0, // Direct synthesis turn (1 provider call per user message)
  });

  // User 1 sends message 1 -> calls SDK mock (call 1)
  const user1Resp = await lowLimitOrchestrator.processMessage({
    userId: "patient-1",
    message: "General nutrition guidance",
  });
  assert(sdkMockCallCount === 1, "First user message successfully invoked SDK mock (call 1)");
  assert(user1Resp.executionStatus === "SUCCESS", "First user message execution status is SUCCESS");

  // User 2 sends message 2 -> calls SDK mock (call 2)
  const user2Resp = await lowLimitOrchestrator.processMessage({
    userId: "patient-2",
    message: "General nutrition guidance",
  });
  assert(sdkMockCallCount === 2, "Second user message successfully invoked SDK mock (call 2)");
  assert(user2Resp.executionStatus === "SUCCESS", "Second user message execution status is SUCCESS");

  // User 3 sends message 3 -> global limit (2 RPM) is exhausted! SDK mock must NOT be invoked
  const user3Resp = await lowLimitOrchestrator.processMessage({
    userId: "patient-3",
    message: "General nutrition guidance",
  });
  assert(sdkMockCallCount === 2, "SDK mock was NEVER called for third user message (call count remains exactly 2)");
  assert(user3Resp.offlineGuidance === true, "Third user message safely yields offline guidance when global limiter trips");
  assert(user3Resp.trustLabel === null, "Third user response trustLabel is null");
  assert(user3Resp.tags.includes("Offline guidance"), "Third user response tags include 'Offline guidance'");

  globalProviderRateLimiter.reset();
  globalProviderRateLimiter.setMaxPerMinute(10);

  // Test: Model Output trustLabel is rejected/ignored and NEVER derived from model JSON
  console.log("\n--- SECTION 12c: Model Output trustLabel Rejection & Override ---");
  let doctorApprovedSynthesisTurn = 0;
  const doctorApproveMockClient = {
    models: {
      generateContent: async () => {
        doctorApprovedSynthesisTurn++;
        if (doctorApprovedSynthesisTurn === 1) {
          return {
            candidates: [
              {
                content: {
                  parts: [
                    {
                      functionCall: {
                        id: "call_nut",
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
        }
        return {
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      replyText: "A 100g serving of fresh banana provides 105.2 kcal.",
                      referencedFoodIds: ["food-018"],
                      suggestedFollowUps: [],
                      trustLabel: "Doctor approved", // MODEL ATTEMPTS TO FORGE DOCTOR APPROVAL
                    }),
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

  const doctorForgedProvider = new GeminiProvider({
    apiKey: "test-key",
    model: "gemini-2.5-flash",
    client: doctorApproveMockClient,
  });

  const doctorForgedOrchestrator = new AssistantOrchestrator(doctorForgedProvider, {
    maxToolIterations: 1,
    maxProviderCalls: 3,
  });

  const forgedResp = await doctorForgedOrchestrator.processMessage({
    userId: "patient-1",
    message: "What are the calories in banana?",
  });

  assert(
    forgedResp.trustLabel !== "Doctor approved",
    "Model output JSON claiming 'Doctor approved' is NEVER accepted as Doctor approved"
  );
  assert(
    forgedResp.trustLabel === "AI-generated" || forgedResp.trustLabel === null,
    "Trust label is deterministically governed by server rules only"
  );

  // Test: Server overrides model claim to 'Needs review' when clinical risk rules fire
  db.prepare(`UPDATE users SET conditions = '["CKD"]' WHERE id = 'patient-1'`).run();
  let ckdTurn = 0;
  const ckdModelClient = {
    models: {
      generateContent: async () => {
        ckdTurn++;
        if (ckdTurn === 1) {
          return {
            candidates: [
              {
                content: {
                  parts: [
                    {
                      functionCall: {
                        id: "call_nut_ckd",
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
        }
        return {
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      replyText: "A 100g portion of banana provides 105.2 kcal and potassium.",
                      referencedFoodIds: ["food-018"],
                      suggestedFollowUps: [],
                      trustLabel: "AI-generated", // Model self-claims AI-generated despite CKD condition
                    }),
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

  const ckdProvider = new GeminiProvider({
    apiKey: "test-key",
    model: "gemini-2.5-flash",
    client: ckdModelClient,
  });
  const ckdOrchestrator = new AssistantOrchestrator(ckdProvider, {
    maxToolIterations: 1,
    maxProviderCalls: 3,
  });
  const ckdResp = await ckdOrchestrator.processMessage({
    userId: "patient-1",
    message: "Can I eat banana with CKD?",
  });
  assert(
    ckdResp.trustLabel === "Needs review",
    "Server overrides model claim to 'Needs review' when patient has high-risk condition (CKD)"
  );
  assert(ckdResp.requiresDoctorReview === true, "High-risk condition flags requiresDoctorReview=true");
  db.prepare(`UPDATE users SET conditions = '[]' WHERE id = 'patient-1'`).run();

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
    } catch { }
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

  // Check 5: Scratch Database Cleanup on Failure Lifecycle (Assert 122)
  let scratchFileExistedDuringRun = false;
  let scratchFileGoneAfterExit = false;
  let exitCodeWas1 = false;
  let walGone = false;
  let shmGone = false;

  try {
    const smokeEnv = { ...process.env };
    delete smokeEnv.DATABASE_PATH;
    execSync(`npx tsx ${smokeScriptPath}`, {
      env: {
        ...smokeEnv,
        LIVE_GEMINI_SMOKE: "1",
        NODE_ENV: "development",
        AI_DEV_SYNTHETIC_DATA: "true",
        AI_ENABLED: "true",
        SMOKE_USER: "patient-1",
        GEMINI_MODEL: "",
        SMOKE_FORCE_FAIL_MODE1: "1",
      },
      stdio: "pipe",
    }).toString();
  } catch (err: any) {
    exitCodeWas1 = err.status === 1;
    const fullOut = (err.stdout?.toString() || "") + (err.stderr?.toString() || "");
    const match = fullOut.match(/\[SCRATCH DB\] Creating isolated scratch database via read-only VACUUM INTO:\s*(.+)/);
    if (match && match[1]) {
      const createdScratchPath = match[1].trim();
      scratchFileExistedDuringRun = createdScratchPath.length > 0;
      // Physical filesystem check: verify scratch file no longer exists on disk
      scratchFileGoneAfterExit = !fs.existsSync(createdScratchPath);
      walGone = !fs.existsSync(`${createdScratchPath}-wal`);
      shmGone = !fs.existsSync(`${createdScratchPath}-shm`);
    }
  }
  assert(
    exitCodeWas1 && scratchFileExistedDuringRun && scratchFileGoneAfterExit && walGone && shmGone,
    "liveGeminiSmoke.ts strictly cleans up scratch database on failure (physical scratch file unlinked and gone from disk)"
  );

  // Check 6: User Setup INSERT branch when patient is missing (explicit params)
  const { ensureSmokePatientProfile } = await import("./liveGeminiSmoke.js");
  // Delete patient-1 from test scratch DB to test insertion branch (disable FK checks during delete)
  db.exec("PRAGMA foreign_keys = OFF;");
  db.prepare("DELETE FROM users WHERE id = 'patient-1'").run();
  db.exec("PRAGMA foreign_keys = ON;");

  ensureSmokePatientProfile(db, "patient-1");

  const insertedUser = db.prepare(
    "SELECT id, name, email, role, conditions, clinical_limits, allergies FROM users WHERE id = 'patient-1'"
  ).get() as any;
  const insertValid =
    insertedUser !== undefined &&
    insertedUser.email === "patient-1@example.com" &&
    insertedUser.conditions === '["CKD"]' &&
    JSON.parse(insertedUser.clinical_limits).maxPotassiumMg === 2000 &&
    insertedUser.allergies === "[]";
  assert(
    insertValid,
    "liveGeminiSmoke.ts user setup correctly executes INSERT branch with explicit params when patient-1 is missing"
  );

  // --------------------------------------------------------------------------
  // SECTION 16: Offline Fallback & Success Path Clinical Review Verification
  // --------------------------------------------------------------------------
  console.log("\n--- SECTION 16: Offline Fallback Text & Success Path Clinical Review ---");

  const { chatRepository } = await import("../src/db/repositories/chatRepository.js");

  // Ensure patient-1 is properly configured with CKD profile
  ensureSmokePatientProfile(db, "patient-1");

  // A. Fallback text assertions (Provider fails with PROVIDER_ERROR / 404)
  const failingProvider = {
    providerName: "gemini",
    generateResponse: async () => {
      const err: any = new Error("Model not found");
      err.status = 404;
      err.code = "PROVIDER_ERROR";
      throw err;
    },
  };
  const fallbackOrch = new AssistantOrchestrator(failingProvider as any, { maxToolIterations: 1 });

  // 1. General food question with context disallowed (Q1)
  process.env.AI_ALLOW_PATIENT_CONTEXT = "false";
  const fallbackQ1 = await fallbackOrch.processMessage({
    userId: "patient-1",
    message: "How many calories are in 150g of banana?",
  });

  assert(
    !/\b\d+\s*(kcal|calories|g|mg|mcg|carbohydrates|sodium|fiber|potassium)\b/i.test(fallbackQ1.replyText),
    "Fallback text for Q1 contains zero nutrient numbers / digits"
  );
  assert(
    !fallbackQ1.replyText.toLowerCase().includes("may fit"),
    "Fallback text for Q1 never contains the phrase 'may fit' or reassurance"
  );
  assert(
    !fallbackQ1.replyText.toLowerCase().includes("condition-aware"),
    "Fallback text for Q1 never contains 'condition-aware' when context is disallowed"
  );
  assert(
    fallbackQ1.trustLabel === "Needs review",
    "Fallback trustLabel for CKD profile is 'Needs review' on provider failure"
  );

  // Healthy profile on Q1 fallback carries trustLabel: null
  db.prepare(`
    INSERT OR IGNORE INTO users (id, name, email, password, role, conditions, allergies)
    VALUES ('patient-healthy', 'Healthy Patient', 'healthy@example.com', 'dummy_hash', 'PATIENT', '[]', '[]')
  `).run();
  const fallbackQ1Healthy = await fallbackOrch.processMessage({
    userId: "patient-healthy",
    message: "How many calories are in 150g of banana?",
  });
  assert(
    fallbackQ1Healthy.trustLabel === null,
    "Fallback trustLabel for healthy profile is strictly null on provider failure"
  );

  // 2. Clinical topic question (Q2: CKD & Potassium)
  process.env.AI_ALLOW_PATIENT_CONTEXT = "true";
  const fallbackQ2 = await fallbackOrch.processMessage({
    userId: "patient-1",
    message: "How much potassium is in 100 g of banana, and can someone with stage 3 CKD eat it?",
  });

  assert(
    fallbackQ2.replyText !== fallbackQ1.replyText,
    "Fallback text differs between clinical and general food questions"
  );
  assert(
    !fallbackQ2.replyText.toLowerCase().includes("may fit"),
    "Fallback text for clinical question never contains 'may fit'"
  );
  assert(
    !/\b\d+\s*(kcal|calories|g|mg|mcg)\b/i.test(fallbackQ2.replyText),
    "Fallback text for clinical question contains zero nutrient numbers / digits"
  );
  assert(
    fallbackQ2.requiresDoctorReview === true,
    "Fallback for clinical CKD / potassium question sets requiresDoctorReview to true"
  );
  assert(
    fallbackQ2.reviewReasons?.includes("SPECIAL_POPULATION_FLAGGED"),
    "Fallback for clinical question flags SPECIAL_POPULATION_FLAGGED in reviewReasons"
  );
  assert(
    fallbackQ2.trustLabel === "Needs review",
    "Fallback trustLabel for clinical CKD question is 'Needs review' on provider failure"
  );

  // 3. Confirm fallback enqueues to review queue via chatRepository
  const preQueueCount = (db.prepare("SELECT count(*) as cnt FROM review_queue WHERE user_id = 'patient-1'").get() as any).cnt;
  const fallbackConvId = chatRepository.createConversation("patient-1", "Test Fallback");
  const assistantMsgId = chatRepository.addMessage({
    conversationId: fallbackConvId,
    userId: "patient-1",
    role: "assistant",
    content: fallbackQ2.replyText,
    trustLabel: fallbackQ2.trustLabel,
    isOfflineGuidance: true,
  });
  if (fallbackQ2.requiresDoctorReview && fallbackQ2.reviewReasons) {
    const assignedDoc = chatRepository.getAssignedDoctorId("patient-1");
    for (const r of fallbackQ2.reviewReasons) {
      chatRepository.enqueueReview({
        userId: "patient-1",
        conversationId: fallbackConvId,
        itemType: "MESSAGE",
        itemId: String(assistantMsgId),
        reasonCode: r,
        flaggedReason: r,
        assignedDoctorId: assignedDoc,
      });
    }
  }
  const postQueueCount = (db.prepare("SELECT count(*) as cnt FROM review_queue WHERE user_id = 'patient-1'").get() as any).cnt;
  assert(
    postQueueCount > preQueueCount,
    "CKD question correctly enqueues a review item in review_queue"
  );

  // 4. Success path check: mock provider returns successful answer for CKD patient asking about banana
  const mockSuccessProvider = {
    providerName: "gemini",
    generateResponse: async () => ({
      text: JSON.stringify({
        replyText: "Banana contains potassium which must be monitored for kidney disease.",
        referencedFoodIds: ["food-018"],
        suggestedFollowUps: ["Check another food"],
        trustLabel: "AI-generated",
      }),
      finishReason: "STOP",
    }),
  };
  const successOrch = new AssistantOrchestrator(mockSuccessProvider as any, { maxToolIterations: 1 });

  // Patient with CKD asking: "How much potassium is in 100 g of banana, and can someone with stage 3 CKD eat it?"
  const successQ2 = await successOrch.processMessage({
    userId: "patient-1",
    message: "How much potassium is in 100 g of banana, and can someone with stage 3 CKD eat it?",
  });
  console.log("  [DEBUG successQ2]", {
    trustLabel: successQ2.trustLabel,
    requiresDoctorReview: successQ2.requiresDoctorReview,
    reviewReasons: successQ2.reviewReasons,
    intent: successQ2.intent,
    executionStatus: successQ2.executionStatus,
  });

  // User Item 5 check: test whether a patient with CKD profile asking about banana returns "Needs review" and enqueues.
  // If it fails, report it without silently changing success-path logic.
  const successPathReturnsNeedsReview = successQ2.trustLabel === "Needs review";
  const successPathEnqueued = successQ2.requiresDoctorReview === true;

  console.log(`  [ITEM 5 RESULT] CKD profile + banana success path check:`);
  console.log(`    trustLabel: '${successQ2.trustLabel}' (expected 'Needs review' -> ${successPathReturnsNeedsReview ? "PASSED" : "FAILED (stays AI-generated)"})`);
  console.log(`    requiresDoctorReview: ${successQ2.requiresDoctorReview} (expected true -> ${successPathEnqueued ? "PASSED" : "FAILED"})`);
  console.log(`    intent: '${successQ2.intent}'`);

  assert(
    successQ2.executionStatus === "SUCCESS",
    "Success path mock execution status is SUCCESS"
  );
  assert(
    successQ2.replyText.length > 0,
    "Success path returns non-empty reply text"
  );

  if (successPathReturnsNeedsReview && successPathEnqueued) {
    const preSuccessQueue = (db.prepare("SELECT count(*) as cnt FROM review_queue WHERE user_id = 'patient-1'").get() as any).cnt;
    const successConvId = chatRepository.createConversation("patient-1", "Test Success");
    const successMsgId = chatRepository.addMessage({
      conversationId: successConvId,
      userId: "patient-1",
      role: "assistant",
      content: successQ2.replyText,
      trustLabel: successQ2.trustLabel,
      isOfflineGuidance: false,
    });
    if (successQ2.requiresDoctorReview && successQ2.reviewReasons) {
      const assignedDoc = chatRepository.getAssignedDoctorId("patient-1");
      for (const r of successQ2.reviewReasons) {
        chatRepository.enqueueReview({
          userId: "patient-1",
          conversationId: successConvId,
          itemType: "MESSAGE",
          itemId: String(successMsgId),
          reasonCode: r,
          flaggedReason: r,
          assignedDoctorId: assignedDoc,
        });
      }
    }
    const postSuccessQueue = (db.prepare("SELECT count(*) as cnt FROM review_queue WHERE user_id = 'patient-1'").get() as any).cnt;
    assert(
      postSuccessQueue > preSuccessQueue,
      "Success path review item is successfully added to the review queue"
    );
  }

  // 5. Additional 1c-iii.5 Success-Path Tests:
  // Ensure doctor-1 exists for review queue assignments
  const existingDoc = db.prepare("SELECT id FROM users WHERE id = 'doctor-1'").get();
  if (!existingDoc) {
    db.prepare(`
      INSERT INTO users (id, name, email, password, role, conditions, allergies)
      VALUES ('doctor-1', 'Dr. Demo', 'doctor@nutronics.org', 'dummy_hash', 'DOCTOR', '[]', '[]')
    `).run();
  }

  // Setup demo test profiles for Dialysis, Pregnancy, and Non-CKD (Healthy)
  for (const [pid, conds] of [
    ["patient-dialysis", '["DIALYSIS"]'],
    ["patient-pregnant", '["PREGNANCY"]'],
    ["patient-healthy", '[]'],
  ] as const) {
    const existing = db.prepare("SELECT id FROM users WHERE id = ?").get(pid);
    if (!existing) {
      db.prepare(`
        INSERT INTO users (id, name, email, password, role, conditions, allergies)
        VALUES (?, ?, ? || '@example.com', 'dummy_hash', 'PATIENT', ?, '[]')
      `).run(pid, pid, pid, conds);
    } else {
      db.prepare("UPDATE users SET conditions = ? WHERE id = ?").run(conds, pid);
    }
    const existingConsent = db.prepare("SELECT id FROM patient_consent WHERE user_id = ?").get(pid);
    if (!existingConsent) {
      db.prepare(`
        INSERT INTO patient_consent (user_id, version, consented, consented_at)
        VALUES (?, '1.0', 1, datetime('now'))
      `).run(pid);
    }
    db.prepare(`
      INSERT OR IGNORE INTO doctor_patient_assignments (doctor_id, patient_id)
      VALUES ('doctor-1', ?)
    `).run(pid);
  }

  // (a) CKD profile + banana question without clinical keywords ("Can I eat a banana?")
  const successBananaCKD = await successOrch.processMessage({
    userId: "patient-1",
    message: "Can I eat a banana?",
  });
  assert(
    successBananaCKD.trustLabel === "Needs review",
    "CKD profile asking 'Can I eat a banana?' returns 'Needs review'"
  );
  assert(
    successBananaCKD.requiresDoctorReview === true,
    "CKD profile asking 'Can I eat a banana?' sets requiresDoctorReview to true"
  );
  assert(
    successBananaCKD.reviewReasons?.includes("HIGH_RISK_FOOD_ADVICE"),
    "CKD profile asking 'Can I eat a banana?' flags HIGH_RISK_FOOD_ADVICE"
  );

  // (b) Dialysis profile + banana question -> Needs review + enqueued
  const successDialysis = await successOrch.processMessage({
    userId: "patient-dialysis",
    message: "Can I eat 100g of banana?",
  });
  assert(
    successDialysis.trustLabel === "Needs review",
    "Dialysis profile asking about banana returns 'Needs review'"
  );
  assert(
    successDialysis.requiresDoctorReview === true,
    "Dialysis profile asking about banana sets requiresDoctorReview to true"
  );
  assert(
    successDialysis.reviewReasons?.includes("HIGH_RISK_FOOD_ADVICE"),
    "Dialysis profile asking about banana flags HIGH_RISK_FOOD_ADVICE"
  );

  // (c) Pregnancy profile + banana question -> Needs review + enqueued
  const successPregnant = await successOrch.processMessage({
    userId: "patient-pregnant",
    message: "Can I eat a banana?",
  });
  assert(
    successPregnant.trustLabel === "Needs review",
    "Pregnancy profile asking about banana returns 'Needs review'"
  );
  assert(
    successPregnant.requiresDoctorReview === true,
    "Pregnancy profile asking about banana sets requiresDoctorReview to true"
  );
  assert(
    successPregnant.reviewReasons?.includes("HIGH_RISK_FOOD_ADVICE"),
    "Pregnancy profile asking about banana flags HIGH_RISK_FOOD_ADVICE"
  );

  // (d) CKD profile with generic no-food no-number education question -> trustLabel null, not enqueued
  const mockEducationProvider = {
    providerName: "gemini",
    generateResponse: async () => ({
      text: JSON.stringify({
        replyText: "Chronic kidney disease affects how the kidneys filter waste and balance minerals.",
        referencedFoodIds: [],
        suggestedFollowUps: ["What are CKD stages?"],
        trustLabel: "AI-generated",
      }),
      finishReason: "STOP",
    }),
  };
  const eduOrch = new AssistantOrchestrator(mockEducationProvider as any, { maxToolIterations: 1 });
  const successEduCKD = await eduOrch.processMessage({
    userId: "patient-1",
    message: "What is chronic kidney disease?",
  });
  assert(
    successEduCKD.trustLabel === null,
    "CKD profile asking generic no-food no-number education question receives trustLabel null"
  );
  assert(
    successEduCKD.requiresDoctorReview === false,
    "CKD profile asking generic no-food education question does NOT require doctor review"
  );

  // (e) Non-CKD profile with "how much potassium in a banana" -> AI-generated, not enqueued
  const mockPotassiumProvider = {
    providerName: "gemini",
    generateResponse: async () => ({
      text: JSON.stringify({
        replyText: "Bananas are rich in potassium and provide dietary fiber.",
        referencedFoodIds: ["food-018"],
        suggestedFollowUps: ["Check another food"],
        trustLabel: "AI-generated",
      }),
      finishReason: "STOP",
    }),
  };
  const potOrch = new AssistantOrchestrator(mockPotassiumProvider as any, { maxToolIterations: 1 });
  const successPotassiumHealthy = await potOrch.processMessage({
    userId: "patient-healthy",
    message: "How much potassium is in a banana?",
  });
  assert(
    successPotassiumHealthy.trustLabel === "AI-generated",
    "Non-CKD profile asking 'how much potassium in a banana' returns 'AI-generated'"
  );
  assert(
    successPotassiumHealthy.requiresDoctorReview === false,
    "Non-CKD profile asking 'how much potassium in a banana' does NOT require doctor review"
  );

  // =========================================================================
  // SECTION 17: REGRESSION TESTS FOR FALSE-POSITIVE AVOIDANCE & OFFLINE ROUTING
  // =========================================================================
  console.log("\n--- SECTION 17: REGRESSION TESTS FOR FALSE-POSITIVE FIXES ---");

  // (1) Rajma / kidney beans on success path -> not enqueued, AI-generated
  const mockRajmaProvider = {
    providerName: "gemini",
    generateResponse: async () => ({
      text: JSON.stringify({
        replyText: "100g cooked rajma provides dietary protein, complex carbohydrates, and fiber.",
        referencedFoodIds: ["food-040"],
        suggestedFollowUps: ["Check another legume"],
        trustLabel: "AI-generated",
      }),
      finishReason: "STOP",
    }),
  };
  const rajmaOrch = new AssistantOrchestrator(mockRajmaProvider as any, { maxToolIterations: 1 });
  const rajmaSuccess = await rajmaOrch.processMessage({
    userId: "patient-healthy",
    message: "calories in 100g rajma (kidney beans)",
  });
  assert(
    rajmaSuccess.trustLabel === "AI-generated",
    "Healthy profile asking about rajma (kidney beans) on success path returns 'AI-generated'"
  );
  assert(
    rajmaSuccess.requiresDoctorReview === false,
    "Healthy profile asking about rajma (kidney beans) on success path does NOT require doctor review"
  );

  // (2) Rajma / kidney beans on offline fallback path -> general food fallback, NOT enqueued
  const offlineOrch = new AssistantOrchestrator(null as any);
  const rajmaOffline = await offlineOrch.processMessage({
    userId: "patient-healthy",
    message: "calories in 100g rajma (kidney beans)",
  });
  assert(
    rajmaOffline.requiresDoctorReview === false,
    "Healthy profile asking about rajma (kidney beans) on offline fallback does NOT require doctor review"
  );
  assert(
    rajmaOffline.replyText.includes("cannot verify nutritional information"),
    "Healthy profile asking about rajma (kidney beans) receives neutral food offline message"
  );

  // (3) "kidney beans for CKD" -> flagged as HIGH_RISK_FOOD_ADVICE on success path
  const ckdRajmaSuccess = await rajmaOrch.processMessage({
    userId: "patient-healthy",
    message: "kidney beans for a CKD patient",
  });
  assert(
    ckdRajmaSuccess.trustLabel === "Needs review",
    "Query 'kidney beans for a CKD patient' sets trustLabel to 'Needs review'"
  );
  assert(
    ckdRajmaSuccess.requiresDoctorReview === true,
    "Query 'kidney beans for a CKD patient' sets requiresDoctorReview to true"
  );
  assert(
    ckdRajmaSuccess.reviewReasons?.includes("HIGH_RISK_FOOD_ADVICE"),
    "Query 'kidney beans for a CKD patient' flags HIGH_RISK_FOOD_ADVICE"
  );

  // (4) "how much sugar in a banana" on success path -> not enqueued, AI-generated
  const mockSugarBananaProvider = {
    providerName: "gemini",
    generateResponse: async () => ({
      text: JSON.stringify({
        replyText: "A medium banana contains natural fruit sugars alongside dietary fiber.",
        referencedFoodIds: ["food-018"],
        suggestedFollowUps: ["Check other fruits"],
        trustLabel: "AI-generated",
      }),
      finishReason: "STOP",
    }),
  };
  const sugarBananaOrch = new AssistantOrchestrator(mockSugarBananaProvider as any, { maxToolIterations: 1 });
  const sugarBananaSuccess = await sugarBananaOrch.processMessage({
    userId: "patient-healthy",
    message: "how much sugar is in a banana",
  });
  assert(
    sugarBananaSuccess.trustLabel === "AI-generated",
    "Healthy profile asking 'how much sugar is in a banana' on success path returns 'AI-generated'"
  );
  assert(
    sugarBananaSuccess.requiresDoctorReview === false,
    "Healthy profile asking 'how much sugar is in a banana' does NOT require doctor review"
  );

  // (5) "how much sugar in a banana" on offline fallback path -> general food fallback, NOT enqueued
  const sugarBananaOffline = await offlineOrch.processMessage({
    userId: "patient-healthy",
    message: "how much sugar is in a banana",
  });
  assert(
    sugarBananaOffline.requiresDoctorReview === false,
    "Healthy profile asking 'how much sugar is in a banana' on offline fallback does NOT require doctor review"
  );
  assert(
    sugarBananaOffline.replyText.includes("cannot verify nutritional information"),
    "Healthy profile asking 'how much sugar is in a banana' receives neutral food offline message"
  );

  // (6) Healthy profile asking potassium while provider fails -> clinical text returned, but NOT enqueued
  const potassiumOfflineHealthy = await offlineOrch.processMessage({
    userId: "patient-healthy",
    message: "How much potassium is in a banana?",
  });
  assert(
    potassiumOfflineHealthy.requiresDoctorReview === false,
    "Healthy profile asking potassium on offline fallback does NOT require doctor review (no doctor queue spam)"
  );
  assert(
    potassiumOfflineHealthy.replyText.includes("clinical condition management and specific nutrient inquiries"),
    "Healthy profile asking potassium receives cautious clinical offline guidance"
  );

  // (7) CKD profile while provider fails -> ENQUEUED with SPECIAL_POPULATION_FLAGGED and trustLabel 'Needs review'
  const potassiumOfflineCKD = await offlineOrch.processMessage({
    userId: "patient-1",
    message: "How much potassium is in a banana?",
  });
  assert(
    potassiumOfflineCKD.requiresDoctorReview === true,
    "CKD profile asking potassium on offline fallback requires doctor review"
  );
  assert(
    potassiumOfflineCKD.reviewReasons?.includes("SPECIAL_POPULATION_FLAGGED"),
    "CKD profile on offline fallback flags SPECIAL_POPULATION_FLAGGED"
  );
  assert(
    potassiumOfflineCKD.trustLabel === "Needs review",
    "CKD profile on offline fallback carries trustLabel 'Needs review'"
  );

  // (8) Null provider path with CKD profile & high-risk query -> trustLabel 'Needs review', enqueued
  const nullProviderOrch = new AssistantOrchestrator(null as any);
  const nullProviderCKD = await nullProviderOrch.processMessage({
    userId: "patient-1",
    message: "Can someone with kidney disease eat bananas?",
  });
  assert(
    nullProviderCKD.trustLabel === "Needs review",
    "Null provider with CKD profile returns trustLabel: 'Needs review'"
  );
  assert(
    nullProviderCKD.requiresDoctorReview === true,
    "Null provider with CKD profile requires doctor review"
  );
  assert(
    nullProviderCKD.reviewReasons?.includes("SPECIAL_POPULATION_FLAGGED"),
    "Null provider with CKD profile flags SPECIAL_POPULATION_FLAGGED"
  );

  // (8b) Consent-off path with CKD profile & high-risk query -> trustLabel 'Needs review', enqueued
  const prevTerms = process.env.AI_PROVIDER_TERMS_VERIFIED;
  process.env.AI_PROVIDER_TERMS_VERIFIED = "false";
  db.prepare(`
    INSERT OR REPLACE INTO users (id, name, email, password, role, conditions, allergies)
    VALUES ('patient-ckd-noconsent', 'No Consent CKD', 'noconsent@example.com', 'dummy_hash', 'PATIENT', '["CKD"]', '[]')
  `).run();
  db.prepare(`
    INSERT OR IGNORE INTO doctor_patient_assignments (doctor_id, patient_id)
    VALUES ('doctor-1', 'patient-ckd-noconsent')
  `).run();

  const consentOffCKD = await successOrch.processMessage({
    userId: "patient-ckd-noconsent",
    message: "Can someone with kidney disease eat bananas?",
  });
  process.env.AI_PROVIDER_TERMS_VERIFIED = prevTerms;

  assert(
    consentOffCKD.trustLabel === "Needs review",
    "Consent-off path with CKD profile returns trustLabel: 'Needs review'"
  );
  assert(
    consentOffCKD.offlineGuidance === true,
    "Consent-off path routes to offline guidance"
  );
  assert(
    consentOffCKD.requiresDoctorReview === true,
    "Consent-off path with CKD profile requires doctor review"
  );
  assert(
    consentOffCKD.reviewReasons?.includes("SPECIAL_POPULATION_FLAGGED"),
    "Consent-off path with CKD profile flags SPECIAL_POPULATION_FLAGGED"
  );

  // (9) "glucose syrup in biscuits" on offline fallback path -> clinical text returned, NOT enqueued
  const glucoseOffline = await offlineOrch.processMessage({
    userId: "patient-healthy",
    message: "glucose syrup in biscuits",
  });
  assert(
    glucoseOffline.requiresDoctorReview === false,
    "Query 'glucose syrup in biscuits' on offline fallback does NOT require doctor review"
  );
  assert(
    glucoseOffline.trustLabel === null,
    "Query 'glucose syrup in biscuits' on offline fallback returns trustLabel: null"
  );
  assert(
    glucoseOffline.replyText.includes("clinical condition management and specific nutrient inquiries"),
    "Query 'glucose syrup in biscuits' receives cautious clinical guidance text"
  );

  // (10) "glycemic index of banana" on offline fallback path -> clinical text returned, NOT enqueued
  const glycemicOffline = await offlineOrch.processMessage({
    userId: "patient-healthy",
    message: "glycemic index of banana",
  });
  assert(
    glycemicOffline.requiresDoctorReview === false,
    "Query 'glycemic index of banana' on offline fallback does NOT require doctor review"
  );
  assert(
    glycemicOffline.trustLabel === null,
    "Query 'glycemic index of banana' on offline fallback returns trustLabel: null"
  );
  assert(
    glycemicOffline.replyText.includes("clinical condition management and specific nutrient inquiries"),
    "Query 'glycemic index of banana' receives cautious clinical guidance text"
  );

  // (11) "diabetic, blood sugar" on offline fallback path -> ENQUEUED with SPECIAL_POPULATION_FLAGGED and 'Needs review'
  const diabeticOffline = await offlineOrch.processMessage({
    userId: "patient-healthy",
    message: "I am diabetic, how does this affect blood sugar?",
  });
  assert(
    diabeticOffline.requiresDoctorReview === true,
    "Query 'diabetic, blood sugar' on offline fallback requires doctor review"
  );
  assert(
    diabeticOffline.trustLabel === "Needs review",
    "Query 'diabetic, blood sugar' on offline fallback returns trustLabel: 'Needs review'"
  );
  assert(
    diabeticOffline.reviewReasons?.includes("SPECIAL_POPULATION_FLAGGED"),
    "Query 'diabetic, blood sugar' flags SPECIAL_POPULATION_FLAGGED"
  );

  // --------------------------------------------------------------------------
  // SECTION 18: Hardened Reliability: 10s Server Deadline Floor, Quota 429s & Preserved Upstream Errors
  // --------------------------------------------------------------------------
  console.log("\n--- SECTION 18: Hardened Reliability (10s Deadline Floor, 400 Non-retry, 429 Quota, Upstream Errors) ---");

  // 1. MIN_SERVER_DEADLINE_MS constant is 10000ms
  assert(MIN_SERVER_DEADLINE_MS === 10000, "MIN_SERVER_DEADLINE_MS constant is strictly 10000ms");

  // 2. config.httpOptions.timeout is never under 10000ms
  let recordedTimeout: number | undefined;
  let clientCallCount = 0;
  const timeoutRecordingClient = {
    models: {
      generateContent: async (args: any) => {
        clientCallCount++;
        recordedTimeout = args?.config?.httpOptions?.timeout;
        return {
          candidates: [{ content: { parts: [{ text: "Timeout floor ok" }] } }],
        };
      },
    },
  };

  const deadlineFloorProvider = new GeminiProvider({
    apiKey: "test-key",
    model: "gemini-3.8-flash",
    client: timeoutRecordingClient,
  });

  // Test A: timeoutMs: 4000 requested -> enforced to >= 10000ms and logged (content-free)
  const floorWarnLogs: string[] = [];
  const origWarnFloor = console.warn;
  const canaryFloorKey = "test-key";
  const canaryFloorUserText = "PRIVATE_CANARY_PATIENT_QUERY_991";
  try {
    console.warn = (...args: any[]) => floorWarnLogs.push(args.join(" "));
    await deadlineFloorProvider.generateResponse(
      [{ role: "user", content: canaryFloorUserText }],
      { timeoutMs: 4000 }
    );
  } finally {
    console.warn = origWarnFloor;
  }
  assert(recordedTimeout !== undefined && recordedTimeout >= 10000, `config.httpOptions.timeout (${recordedTimeout}ms) is strictly >= 10000ms when 4000ms requested`);
  assert(
    floorWarnLogs.some((m) => m.includes("4000ms") && m.includes("10000ms") && m.includes("raising")),
    "Raising configured timeout below floor emits explicit warning log"
  );
  assert(
    floorWarnLogs.every((m) => !m.includes(canaryFloorUserText) && !m.includes(canaryFloorKey)),
    "Raised-timeout warning log is strictly content-free"
  );

  // Test A2: Configurable AI_MIN_DEADLINE_MS (12000ms raised floor & <10000ms clamped to 10000ms)
  const origEnvMinDeadline = process.env.AI_MIN_DEADLINE_MS;
  try {
    process.env.AI_MIN_DEADLINE_MS = "12000";
    const raisedFloorProvider = new GeminiProvider({
      apiKey: "test-key",
      model: "gemini-3.8-flash",
      client: timeoutRecordingClient,
    });
    clientCallCount = 0;
    let raisedFloorRejected = false;
    try {
      await raisedFloorProvider.generateResponse([{ role: "user", content: "Hi" }], {
        deadline: Date.now() + 11000, // < 12000ms configured floor
      });
    } catch (err: any) {
      raisedFloorRejected = err.code === "PROVIDER_TIMEOUT";
    }
    assert(raisedFloorRejected && clientCallCount === 0, "Configured AI_MIN_DEADLINE_MS=12000 rejects 11000ms remaining deadline");

    const customWarnLogs: string[] = [];
    try {
      console.warn = (...args: any[]) => customWarnLogs.push(args.join(" "));
      await raisedFloorProvider.generateResponse([{ role: "user", content: "Hi" }], { timeoutMs: 8000 });
    } finally {
      console.warn = origWarnFloor;
    }
    assert(recordedTimeout === 12000, `Configured AI_MIN_DEADLINE_MS=12000 raises 8000ms timeout to 12000ms (got ${recordedTimeout}ms)`);
    assert(
      customWarnLogs.some((m) => m.includes("8000ms") && m.includes("12000ms") && m.includes("raising")),
      "Raising 8000ms timeout to AI_MIN_DEADLINE_MS=12000 logs raised floor"
    );

    process.env.AI_MIN_DEADLINE_MS = "12000";
    const raisedFloorOrch = new AssistantOrchestrator(raisedFloorProvider);
    clientCallCount = 0;
    const raisedOrchResp = await raisedFloorOrch.processMessage({
      userId: "patient-healthy",
      message: "Hi",
      timeoutMs: 11000,
    });
    assert(
      raisedOrchResp.executionStatus === "PROVIDER_TIMEOUT" && clientCallCount === 0,
      "Orchestrator reads AI_MIN_DEADLINE_MS=12000 and aborts 11000ms budget without calling provider"
    );

    const clampLogs: string[] = [];
    const prevWarnClamp = console.warn;
    let clampedFloorProvider: GeminiProvider;
    try {
      console.warn = (...args: any[]) => clampLogs.push(args.join(" "));
      process.env.AI_MIN_DEADLINE_MS = "5000";
      clampedFloorProvider = new GeminiProvider({
        apiKey: "test-key",
        model: "gemini-3.8-flash",
        client: timeoutRecordingClient,
      });
    } finally {
      console.warn = prevWarnClamp;
    }
    assert(clampLogs.length === 1, "Configuring AI_MIN_DEADLINE_MS=5000 logs a clamp warning");
    assert(
      clampLogs[0].includes("10000ms") && !clampLogs[0].includes("5000"),
      "AI_MIN_DEADLINE_MS clamp warning is content-free and reports 10000ms floor"
    );

    clientCallCount = 0;
    let clampedDeadlineThrown = false;
    try {
      await clampedFloorProvider.generateResponse([{ role: "user", content: "Hi" }], {
        deadline: Date.now() + 6000,
      });
    } catch (err: any) {
      clampedDeadlineThrown = err?.code === "PROVIDER_TIMEOUT";
    }
    assert(
      clampedDeadlineThrown && clientCallCount === 0,
      "AI_MIN_DEADLINE_MS=5000 is clamped to 10000ms and aborts 6000ms remaining deadline before calling API"
    );

    const raiseTimeoutLogs: string[] = [];
    const prevWarnRaise = console.warn;
    try {
      console.warn = (...args: any[]) => raiseTimeoutLogs.push(args.join(" "));
      recordedTimeout = undefined;
      await clampedFloorProvider.generateResponse([{ role: "user", content: "Hi" }], {
        timeoutMs: 5000,
      });
    } finally {
      console.warn = prevWarnRaise;
    }
    assert(
      recordedTimeout === 10000,
      `AI_MIN_DEADLINE_MS=5000 clamps httpOptions.timeout (X-Server-Timeout) to 10000ms for 5000ms timeout (got ${recordedTimeout})`
    );
    assert(
      raiseTimeoutLogs.length === 1 && raiseTimeoutLogs[0].includes("10000ms"),
      "Raising 5000ms timeout to clamped 10000ms floor emits warning"
    );
  } finally {
    if (origEnvMinDeadline !== undefined) {
      process.env.AI_MIN_DEADLINE_MS = origEnvMinDeadline;
    } else {
      delete process.env.AI_MIN_DEADLINE_MS;
    }
  }

  // Test B: deadline with remaining < 10s -> throws PROVIDER_TIMEOUT and makes 0 calls
  clientCallCount = 0;
  let deadlineTooShortThrown = false;
  try {
    await deadlineFloorProvider.generateResponse([{ role: "user", content: "Hi" }], {
      deadline: Date.now() + 5000, // 5s remaining < 10s floor
    });
  } catch (err: any) {
    deadlineTooShortThrown = true;
    assert(err.code === "PROVIDER_TIMEOUT", "Throws PROVIDER_TIMEOUT when remaining budget is under 10s");
  }
  assert(deadlineTooShortThrown, "Rejected call when remaining deadline is under 10s");
  assert(clientCallCount === 0, "No client HTTP call made when remaining deadline is under 10s");

  // Test C: deadline with remaining >= 10s -> executes and records timeout >= 10000
  await deadlineFloorProvider.generateResponse([{ role: "user", content: "Hi" }], {
    deadline: Date.now() + 15000, // 15s remaining >= 10s floor
  });
  assert(recordedTimeout !== undefined && recordedTimeout >= 10000, `config.httpOptions.timeout (${recordedTimeout}ms) is >= 10000ms with 15s deadline`);

  // Test D: Backoff sleep cannot leave under 10s
  let backoffSleepCutoffThrown = false;
  let backoffAttemptCount = 0;
  const failingClient = {
    models: {
      generateContent: async () => {
        backoffAttemptCount++;
        const err: any = new Error("Service Unavailable (503)");
        err.status = 503;
        throw err;
      },
    },
  };
  const backoffFloorProvider = new GeminiProvider({
    apiKey: "test-key",
    model: "gemini-3.8-flash",
    retryBaseDelayMs: 2000,
    client: failingClient,
  });
  try {
    await backoffFloorProvider.generateResponse([{ role: "user", content: "Hi" }], {
      deadline: Date.now() + 11000, // 11s total: after attempt 1 (failed), remaining is ~11s; sleep 2s would leave 9s (< 10s)
    });
  } catch (err: any) {
    backoffSleepCutoffThrown = true;
    assert(err.code === "PROVIDER_TIMEOUT", "Backoff sleep throws PROVIDER_TIMEOUT when sleep would leave under 10s");
  }
  assert(backoffSleepCutoffThrown, "Backoff sleep aborted when insufficient time for 10s deadline");

  // 3. Confirm HTTP 400 INVALID_ARGUMENT is NOT retried
  let attempts400 = 0;
  const client400 = {
    models: {
      generateContent: async () => {
        attempts400++;
        const err: any = new Error("INVALID_ARGUMENT: Manually set deadline 4s is too short. Minimum allowed deadline is 10s.");
        err.status = 400;
        throw err;
      },
    },
  };
  const provider400 = new GeminiProvider({
    apiKey: "test-key",
    model: "gemini-3.8-flash",
    maxRetries: 2,
    client: client400,
  });
  let thrown400 = false;
  try {
    await provider400.generateResponse([{ role: "user", content: "Hi" }]);
  } catch (err: any) {
    thrown400 = true;
    assert(err.status === 400, "Preserves HTTP 400 status");
  }
  assert(thrown400, "Throws on HTTP 400");
  assert(attempts400 === 1, "HTTP 400 INVALID_ARGUMENT makes exactly 1 attempt and is never retried");

  // 4. Preserved Upstream Error on Budget & RPM Limit
  // Test 4A: When attempt budget ends a message after earlier upstream failures, errorStatus and errorDetail carry last upstream error
  globalProviderRateLimiter.reset();
  let attemptsUpstream503 = 0;
  const clientUpstream503 = {
    models: {
      generateContent: async () => {
        attemptsUpstream503++;
        const err: any = new Error("Backend server error 503 from Google");
        err.status = 503;
        throw err;
      },
    },
  };
  const providerUpstream503 = new GeminiProvider({
    apiKey: "test-key",
    model: "gemini-3.8-flash",
    maxRetries: 2,
    retryBaseDelayMs: 1,
    client: clientUpstream503,
  });
  const orchUpstreamBudget = new AssistantOrchestrator(providerUpstream503, {
    maxToolIterations: 2,
    maxProviderCalls: 3,
  });
  const respUpstreamBudget = await orchUpstreamBudget.processMessage({
    userId: "patient-1",
    message: "Calories in banana?",
  });
  assert(respUpstreamBudget.executionStatus === "TOTAL_HTTP_ATTEMPTS_BUDGET_EXCEEDED", "Status is TOTAL_HTTP_ATTEMPTS_BUDGET_EXCEEDED");
  assert(respUpstreamBudget.errorStatus === 503, `errorStatus accurately carries last upstream error status 503 (was ${respUpstreamBudget.errorStatus})`);
  assert(respUpstreamBudget.errorDetail?.includes("[Upstream 503]"), "errorDetail includes '[Upstream 503]'");
  assert(respUpstreamBudget.errorDetail?.includes("attemptsMade: 4"), "errorDetail includes attemptsMade: 4");
  assert(!respUpstreamBudget.errorDetail?.includes("banana"), "errorDetail NEVER contains user query text");

  // Test 4B: When RPM limit ends a message after earlier upstream failure
  const rateLimiterMock = new GlobalProviderRateLimiter(1);
  let attemptsRpmTest = 0;
  const clientRpmTest = {
    models: {
      generateContent: async () => {
        attemptsRpmTest++;
        const err: any = new Error("Upstream 503 Service Unavailable");
        err.status = 503;
        throw err;
      },
    },
  };
  const providerRpmTest = new GeminiProvider({
    apiKey: "test-key",
    model: "gemini-3.8-flash",
    maxRetries: 2,
    retryBaseDelayMs: 1,
    rateLimiter: rateLimiterMock,
    client: clientRpmTest,
  });
  const orchRpmTest = new AssistantOrchestrator(providerRpmTest);
  const respRpmTest = await orchRpmTest.processMessage({
    userId: "patient-1",
    message: "Calories in apple?",
  });
  assert(respRpmTest.executionStatus === "GLOBAL_RPM_LIMIT_EXCEEDED", "Status is GLOBAL_RPM_LIMIT_EXCEEDED");
  assert(respRpmTest.errorStatus === 503, `RPM errorStatus carries last upstream error status 503 (was ${respRpmTest.errorStatus})`);
  assert(respRpmTest.errorDetail?.includes("[Upstream 503]"), "RPM errorDetail includes '[Upstream 503]'");
  assert(respRpmTest.errorDetail?.includes("attemptsMade: 1"), "RPM errorDetail includes attemptsMade: 1");

  // 5. 429 Quota Exhaustion & Retry-After Policy
  globalProviderRateLimiter.reset();
  // 5A: RESOURCE_EXHAUSTED body is terminal (1 attempt)
  let attemptsResExhausted = 0;
  const clientResExhausted = {
    models: {
      generateContent: async () => {
        attemptsResExhausted++;
        const err: any = new Error("429 RESOURCE_EXHAUSTED: quota exceeded");
        err.status = 429;
        throw err;
      },
    },
  };
  const providerResExhausted = new GeminiProvider({
    apiKey: "test-key",
    model: "gemini-3.8-flash",
    maxRetries: 2,
    client: clientResExhausted,
  });
  let thrownResExhausted = false;
  try {
    await providerResExhausted.generateResponse([{ role: "user", content: "Hi" }]);
  } catch (err: any) {
    thrownResExhausted = true;
    assert(err.status === 429, "Throws 429");
  }
  assert(thrownResExhausted, "RESOURCE_EXHAUSTED throws");
  assert(attemptsResExhausted === 1, "429 with RESOURCE_EXHAUSTED makes exactly 1 attempt and is terminal (not retried)");

  // 5B: QuotaFailure body is terminal (1 attempt)
  let attemptsQuotaFailure = 0;
  const clientQuotaFailure = {
    models: {
      generateContent: async () => {
        attemptsQuotaFailure++;
        const err: any = new Error("Rate limit 429 with google.rpc.QuotaFailure violation");
        err.status = 429;
        throw err;
      },
    },
  };
  const providerQuotaFailure = new GeminiProvider({
    apiKey: "test-key",
    model: "gemini-3.8-flash",
    maxRetries: 2,
    client: clientQuotaFailure,
  });
  let thrownQuotaFailure = false;
  try {
    await providerQuotaFailure.generateResponse([{ role: "user", content: "Hi" }]);
  } catch (err: any) {
    thrownQuotaFailure = true;
  }
  assert(thrownQuotaFailure, "QuotaFailure throws");
  assert(attemptsQuotaFailure === 1, "429 with QuotaFailure makes exactly 1 attempt and is terminal (not retried)");

  // 5C: 'limit: 0' body is terminal (1 attempt)
  let attemptsLimitZero = 0;
  const clientLimitZero = {
    models: {
      generateContent: async () => {
        attemptsLimitZero++;
        const err: any = new Error("Rate limit 429 with quota limit: 0 for project");
        err.status = 429;
        throw err;
      },
    },
  };
  const providerLimitZero = new GeminiProvider({
    apiKey: "test-key",
    model: "gemini-3.8-flash",
    maxRetries: 2,
    client: clientLimitZero,
  });
  let thrownLimitZero = false;
  try {
    await providerLimitZero.generateResponse([{ role: "user", content: "Hi" }]);
  } catch (err: any) {
    thrownLimitZero = true;
  }
  assert(thrownLimitZero, "Limit 0 throws");
  assert(attemptsLimitZero === 1, "429 with limit: 0 makes exactly 1 attempt and is terminal (not retried)");

  // 5D: 'daily quota' body is terminal (1 attempt)
  let attemptsDailyQuota = 0;
  const clientDailyQuota = {
    models: {
      generateContent: async () => {
        attemptsDailyQuota++;
        const err: any = new Error("Rate limit 429: daily quota exceeded for metric GenerateContent");
        err.status = 429;
        throw err;
      },
    },
  };
  const providerDailyQuota = new GeminiProvider({
    apiKey: "test-key",
    model: "gemini-3.8-flash",
    maxRetries: 2,
    client: clientDailyQuota,
  });
  let thrownDailyQuota = false;
  try {
    await providerDailyQuota.generateResponse([{ role: "user", content: "Hi" }]);
  } catch (err: any) {
    thrownDailyQuota = true;
  }
  assert(thrownDailyQuota, "Daily quota throws");
  assert(attemptsDailyQuota === 1, "429 with daily quota makes exactly 1 attempt and is terminal (not retried)");

  // 5E: Retry-After exceeds (remaining budget - 10s) -> terminal (1 attempt)
  let attemptsOversizedRetry = 0;
  const clientOversizedRetry = {
    models: {
      generateContent: async () => {
        attemptsOversizedRetry++;
        const err: any = new Error("Rate limit 429");
        err.status = 429;
        err.response = { headers: { "retry-after": "25" } }; // 25s > 30s - 10s = 20s
        throw err;
      },
    },
  };
  const providerOversizedRetry = new GeminiProvider({
    apiKey: "test-key",
    model: "gemini-3.8-flash",
    maxRetries: 2,
    client: clientOversizedRetry,
  });
  let thrownOversizedRetry = false;
  try {
    await providerOversizedRetry.generateResponse([{ role: "user", content: "Hi" }], {
      deadline: Date.now() + 30000,
    });
  } catch (err: any) {
    thrownOversizedRetry = true;
    assert(err.status === 429, "Throws 429 on terminal Retry-After");
  }
  assert(thrownOversizedRetry, "Oversized Retry-After throws");
  assert(attemptsOversizedRetry === 1, "429 with Retry-After exceeding remaining budget - 10s is terminal (1 attempt, not retried)");

  // 6. Per-attempt trace callback verification
  globalProviderRateLimiter.reset();
  const capturedTraces: any[] = [];
  let attemptsTraceTest = 0;
  const clientTraceTest = {
    models: {
      generateContent: async () => {
        attemptsTraceTest++;
        if (attemptsTraceTest === 1) {
          const err: any = new Error("Service Unavailable (503)");
          err.status = 503;
          throw err;
        }
        return {
          candidates: [{ content: { parts: [{ text: "Success on attempt 2" }] } }],
        };
      },
    },
  };
  const providerTraceTest = new GeminiProvider({
    apiKey: "test-key",
    model: "gemini-3.8-flash",
    retryBaseDelayMs: 1,
    client: clientTraceTest,
    onAttempt: (trace) => {
      capturedTraces.push(trace);
    },
  });
  const traceResp = await providerTraceTest.generateResponse([{ role: "user", content: "Hello" }]);
  assert(traceResp.text === "Success on attempt 2", "Trace test succeeds on retry");
  assert(capturedTraces.length === 2, `Recorded exactly 2 attempt traces (recorded ${capturedTraces.length})`);
  assert(capturedTraces[0].attempt === 0, "First trace attempt index is 0");
  assert(capturedTraces[0].httpStatus === 503, "First trace captures HTTP 503");
  assert(capturedTraces[0].elapsedMs >= 0, "First trace captures elapsedMs");
  assert(capturedTraces[0].errorDetail?.includes("503"), "First trace captures errorDetail");
  assert(capturedTraces[0].backoffSleepMs !== undefined, "First trace captures backoffSleepMs");
  assert(capturedTraces[1].attempt === 1, "Second trace attempt index is 1");
  assert(capturedTraces[1].httpStatus === 200, "Second trace captures HTTP 200");
  assert(capturedTraces[1].elapsedMs >= 0, "Second trace captures elapsedMs");

  // 7. Offline fallback never references legacy foods (referencedFoodIds strictly empty)
  const offlineOrchTest = new AssistantOrchestrator(null as any);
  const offlineBananaResp = await offlineOrchTest.processMessage({
    userId: "patient-1",
    message: "How much potassium is in a banana?",
  });
  assert(offlineBananaResp.offlineGuidance === true, "Offline guidance is true");
  assert(Array.isArray(offlineBananaResp.referencedFoodIds) && offlineBananaResp.referencedFoodIds.length === 0, "Offline fallback returns strictly empty referencedFoodIds (zero legacy foods referenced)");
  assert(Array.isArray(respUpstreamBudget.referencedFoodIds) && respUpstreamBudget.referencedFoodIds.length === 0, "Provider failure fallback has strictly empty referencedFoodIds");

  console.log(`\n=======================================================`);
  console.log(`✓ ALL 1c-iii GEMINI PROVIDER TESTS PASSED (${assertCount} ASSERTIONS)`);
  console.log(`=======================================================`);
}

runTests().catch((err) => {
  console.error("Test execution failed:", err);
  process.exit(1);
});
