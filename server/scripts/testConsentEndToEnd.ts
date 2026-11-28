import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import express from "express";

console.log("=== RUNNING CONSENT ROUTE END-TO-END TEST ===");

const tempDbPath = path.join(os.tmpdir(), `nutronics_test_consent_e2e_${Date.now()}.sqlite`);
process.env.DATABASE_PATH = tempDbPath;
process.env.NODE_ENV = "development";
process.env.AI_ENABLED = "true";
process.env.AI_PROVIDER_TERMS_VERIFIED = "true";
process.env.AI_DEV_SYNTHETIC_DATA = "true";
process.env.AI_ALLOW_PATIENT_CONTEXT = "true";

function cleanup(dbPath: string) {
  for (const ext of ["", "-wal", "-shm"]) {
    const p = `${dbPath}${ext}`;
    if (fs.existsSync(p)) {
      try {
        fs.unlinkSync(p);
      } catch {}
    }
  }
}

let server: any;

try {
  cleanup(tempDbPath);

  // Initialize DB and repositories with the scratch DB
  const { db } = await import("../src/db/schema.js");
  const { userRepository, CURRENT_CONSENT_VERSION } = await import("../src/db/repositories/userRepository.js");
  const { createAssistantRouter } = await import("../src/routes/assistant.js");
  const { consentRouter } = await import("../src/routes/consent.js");
  const { FakeProvider } = await import("../src/services/llm/fakeProvider.js");

  console.log(`[TEST DB] Scratch DB path: ${tempDbPath}`);
  console.log(`[CONSENT] CURRENT_CONSENT_VERSION is: "${CURRENT_CONSENT_VERSION}"`);

  // Insert test synthetic dev patient and verified spinach row
  db.prepare(`
    INSERT OR REPLACE INTO users (id, email, password, name, role, conditions)
    VALUES ('patient-1', 'patient1@test.com', 'hash', 'Test Patient One', 'PATIENT', '["DIABETES"]')
  `).run();
  db.prepare(`
    INSERT OR REPLACE INTO foods (id, name, category, servingSize, calories, proteinG, carbsG, fatG, fiberG, sodiumMg, sugarG, potassiumMg, phosphorusMg, source, isEstimated)
    VALUES ('food-029', 'Spinach', 'Green Leafy Vegetables', '100 g', 24.4, 2.1, 2.1, 0.3, 2.2, 44, 0.4, 583, 29, 'IFCT2017', 0)
  `).run();

  // Create isolated express app
  const app = express();
  app.use(express.json());

  app.use((req: any, _res, next) => {
    req.user = { id: "patient-1", role: "PATIENT", email: "patient1@test.com", name: "Test Patient One" };
    next();
  });

  const mockProvider = new FakeProvider();
  for (let i = 0; i < 2; i++) {
    mockProvider.enqueueResponse({
      text: "Checking spinach nutrition.",
      toolCalls: [{ id: `c-e2e-${i}`, name: "get_food_nutrition", args: { food_id: "food-029", grams: 100 } }],
      finishReason: "TOOL_CALLS",
    });
    mockProvider.enqueueResponse({
      text: "Received spinach nutrition.",
      finishReason: "STOP",
    });
    mockProvider.enqueueResponse({
      text: JSON.stringify({
        replyText: "100g of Spinach provides 24.4 kcal.",
        referencedFoodIds: ["food-029"],
        suggestedFollowUps: [],
        trustLabel: "AI-generated",
      }),
      finishReason: "STOP",
    });
  }

  app.use("/api/patient/consent", consentRouter);
  app.use("/api/patient/assistant", createAssistantRouter({ provider: mockProvider }));

  await new Promise<void>((resolve) => {
    server = app.listen(0, () => resolve());
  });

  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;

  async function api(endpoint: string, options: { method?: string; body?: any } = {}) {
    const res = await fetch(`${baseUrl}${endpoint}`, {
      method: options.method || "GET",
      headers: { "Content-Type": "application/json" },
      body: options.body ? JSON.stringify(options.body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    return { status: res.status, data };
  }

  // 1. Initial State: No consent granted
  console.log("\n[STEP 1] Check initial consent status...");
  const initRes = await api("/api/patient/consent");
  assert.equal(initRes.status, 200);
  assert.equal(initRes.data.status, "NOT_GRANTED");
  assert.equal(initRes.data.version, null);
  assert.equal(initRes.data.requiredVersion, CURRENT_CONSENT_VERSION);
  console.log("✓ Initial consent is NOT_GRANTED, requiredVersion is", CURRENT_CONSENT_VERSION);

  // 1b. Ask assistant WITHOUT consent: MUST return offline guidance with 0 provider calls
  console.log("\n[STEP 1b] Ask assistant without consent: must be offline with 0 provider calls...");
  const noConsentAskRes = await api("/api/patient/assistant/ask", {
    method: "POST",
    body: { message: "How many calories in 100g banana?" },
  });
  assert.equal(noConsentAskRes.status, 200);
  assert.equal(noConsentAskRes.data.offlineGuidance, true, "Without consent, offlineGuidance must be true");
  assert.equal(noConsentAskRes.data.trustLabel, "Needs review", "Without consent, sensitive patient gets trustLabel 'Needs review'");
  assert.equal(noConsentAskRes.data.requiresDoctorReview, true, "Without consent, sensitive patient sets requiresDoctorReview=true");
  assert.equal(
    noConsentAskRes.data.tags.includes("Offline guidance"),
    true,
    "Without consent, tags must include 'Offline guidance'"
  );
  assert.equal(
    mockProvider.getRecordedRequests().length,
    0,
    "Mock provider must NOT be invoked when consent is missing"
  );

  // 2. Grant consent via POST route
  console.log("\n[STEP 2] Grant consent via POST /api/patient/consent...");
  const grantRes = await api("/api/patient/consent", {
    method: "POST",
    body: { action: "grant" },
  });
  assert.equal(grantRes.status, 200);
  assert.equal(grantRes.data.success, true);
  assert.equal(grantRes.data.status, "GRANTED");
  assert.equal(grantRes.data.version, CURRENT_CONSENT_VERSION);
  console.log("✓ Consent successfully granted via route with version:", grantRes.data.version);

  // 3. Verify GET returns GRANTED with exact version matching CURRENT_CONSENT_VERSION
  console.log("\n[STEP 3] Verify GET returns GRANTED...");
  const verifyRes = await api("/api/patient/consent");
  assert.equal(verifyRes.status, 200);
  assert.equal(verifyRes.data.status, "GRANTED");
  assert.equal(verifyRes.data.version, CURRENT_CONSENT_VERSION);
  assert.equal(verifyRes.data.requiredVersion, CURRENT_CONSENT_VERSION);
  console.log("✓ GET confirms status GRANTED and version matches requiredVersion exactly");

  // 4. Verify userRepository.hasValidConsent directly
  console.log("\n[STEP 4] Verify userRepository.hasValidConsent...");
  const hasValid = userRepository.hasValidConsent("patient-1");
  assert.equal(hasValid, true, "hasValidConsent must return true after grant");
  console.log("✓ userRepository.hasValidConsent('patient-1') is true");

  // 5. Ask assistant: with valid consent, provider MUST be called and MUST NOT go offline due to consent
  console.log("\n[STEP 5] Ask assistant via POST /api/patient/assistant/ask...");
  const requestsBefore = mockProvider.getRecordedRequests().length;
  const askRes = await api("/api/patient/assistant/ask", {
    method: "POST",
    body: { message: "How many calories in 100g banana?" },
  });

  assert.equal(askRes.status, 200);
  console.log("POST /api/patient/assistant/ask response:", {
    trustLabel: askRes.data.trustLabel,
    tags: askRes.data.tags,
    intent: askRes.data.intent,
  });

  assert.equal(askRes.data.trustLabel, "AI-generated", "Must be AI-generated when provider succeeds");
  assert.equal(
    askRes.data.tags.includes("Offline guidance"),
    false,
    "Response must NOT go offline due to consent"
  );
  assert.ok(
    mockProvider.getRecordedRequests().length >= requestsBefore + 1,
    "Mock provider must have been invoked"
  );
  console.log("✓ Assistant responded with AI-generated reply; provider was called; NOT offline due to consent");

  // 6. Revoke consent: provider must NOT be called on subsequent ask
  console.log("\n[STEP 6] Revoke consent via POST /api/patient/consent...");
  const revokeRes = await api("/api/patient/consent", {
    method: "POST",
    body: { action: "revoke" },
  });
  assert.equal(revokeRes.status, 200);
  assert.equal(revokeRes.data.status, "REVOKED");
  assert.equal(userRepository.hasValidConsent("patient-1"), false);

  const countBeforeRevokedAsk = mockProvider.getRecordedRequests().length;
  const revokedAskRes = await api("/api/patient/assistant/ask", {
    method: "POST",
    body: { message: "How many calories in 100g banana?" },
  });
  assert.equal(revokedAskRes.status, 200);
  assert.equal(revokedAskRes.data.offlineGuidance, true, "Revoked consent must return offlineGuidance=true");
  assert.equal(revokedAskRes.data.trustLabel, "Needs review", "Revoked consent for sensitive patient carries trustLabel 'Needs review'");
  assert.equal(revokedAskRes.data.requiresDoctorReview, true, "Revoked consent sensitive patient sets requiresDoctorReview=true");
  assert.equal(
    mockProvider.getRecordedRequests().length,
    countBeforeRevokedAsk,
    "Provider call count must not increase after consent revocation"
  );
  console.log("✓ Revoked consent: offlineGuidance=true, trustLabel='Needs review', requiresDoctorReview=true, 0 provider calls");

  // 7. Old consent version: must be rejected fail-closed to offline guidance
  console.log("\n[STEP 7] Set outdated consent version '0.9' directly in DB...");
  userRepository.setConsent("patient-1", true, "0.9");
  assert.equal(userRepository.hasValidConsent("patient-1"), false, "Outdated version must not be valid");

  const countBeforeOldVerAsk = mockProvider.getRecordedRequests().length;
  const oldVerAskRes = await api("/api/patient/assistant/ask", {
    method: "POST",
    body: { message: "How many calories in 100g banana?" },
  });
  assert.equal(oldVerAskRes.status, 200);
  assert.equal(oldVerAskRes.data.offlineGuidance, true, "Outdated version must return offlineGuidance=true");
  assert.equal(oldVerAskRes.data.trustLabel, "Needs review", "Outdated version for sensitive patient carries trustLabel 'Needs review'");
  assert.equal(oldVerAskRes.data.requiresDoctorReview, true, "Outdated version sensitive patient sets requiresDoctorReview=true");
  assert.equal(
    mockProvider.getRecordedRequests().length,
    countBeforeOldVerAsk,
    "Provider call count must not increase for outdated consent version"
  );
  console.log("✓ Outdated consent version: offlineGuidance=true, trustLabel='Needs review', requiresDoctorReview=true, 0 provider calls");

  // 8. Re-grant consent via route: provider called again
  console.log("\n[STEP 8] Re-grant consent via route...");
  const regrantRes = await api("/api/patient/consent", {
    method: "POST",
    body: { action: "grant" },
  });
  assert.equal(regrantRes.status, 200);
  assert.equal(regrantRes.data.status, "GRANTED");
  assert.equal(regrantRes.data.version, CURRENT_CONSENT_VERSION);
  assert.equal(userRepository.hasValidConsent("patient-1"), true);

  const countBeforeRegrantAsk = mockProvider.getRecordedRequests().length;
  const regrantAskRes = await api("/api/patient/assistant/ask", {
    method: "POST",
    body: { message: "How many calories in 100g banana?" },
  });
  assert.equal(regrantAskRes.status, 200);
  assert.equal(regrantAskRes.data.trustLabel, "AI-generated");
  assert.equal(regrantAskRes.data.offlineGuidance, false);
  assert.ok(mockProvider.getRecordedRequests().length >= countBeforeRegrantAsk + 1);
  console.log("✓ Re-granting consent via route restored provider calls successfully");

  console.log("\n=======================================================");
  console.log("✓ CONSENT ROUTE END-TO-END TEST PASSED SUCCESSFULLY");
  console.log("=======================================================\n");
} finally {
  if (server) {
    server.close();
  }
  cleanup(tempDbPath);
}
