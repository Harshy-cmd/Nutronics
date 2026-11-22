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

  // Insert test synthetic dev patient
  db.prepare(`
    INSERT OR REPLACE INTO users (id, email, password, name, role, conditions)
    VALUES ('patient-1', 'patient1@test.com', 'hash', 'Test Patient One', 'PATIENT', '["DIABETES"]')
  `).run();

  // Create isolated express app
  const app = express();
  app.use(express.json());

  app.use((req: any, _res, next) => {
    req.user = { id: "patient-1", role: "PATIENT", email: "patient1@test.com", name: "Test Patient One" };
    next();
  });

  const mockProvider = new FakeProvider({
    chatResponse: "100g of banana has 105.2 calories and 306 mg potassium.",
  });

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

  console.log("\n=======================================================");
  console.log("✓ CONSENT ROUTE END-TO-END TEST PASSED SUCCESSFULLY");
  console.log("=======================================================\n");
} finally {
  if (server) {
    server.close();
  }
  cleanup(tempDbPath);
}
