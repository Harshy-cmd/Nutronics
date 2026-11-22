# Nutronics AI Nutrition Assistant: System Specification & Progress Report

**Feature Branch:** `feature/ai-nutrition-assistant`  
**Target Environment:** Node.js (v24+ ESM), SQLite (`node:sqlite`), React 18 + Vite, Google Gemini (`@google/genai`)  
**Clinical Scope:** Clinical-grade dietary & nutrition guidance tailored for Indian healthcare contexts (e.g., CKD Stage 1–5, Diabetes, Dialysis, Hypertension, Pregnancy) using ICMR-NIN IFCT 2017 food composition data.

---

## 1. Executive Summary & Clinical Philosophy

The **AI Nutrition Assistant** is an intelligent clinical nutrition subsystem embedded within Nutronics. Unlike consumer diet bots that guess nutritional values or offer loose wellness advice, Nutronics operates under strict clinical-grade, fail-closed safety mandates:

1. **Deterministic Grounding Over Hallucination:** The Large Language Model (LLM) is **never** permitted to invent, estimate, or derive nutrient values from its training weights. Any stated nutrient quantity must match ground truths retrieved by deterministic database tools during Pass 1.
2. **Three-Tier Trust Label Governance:** Responses carry deterministic trust labels enforced by backend rules:
   - `"AI-generated"`: Normal grounded response for low-risk scenarios.
   - `"Needs review"`: Flagged when clinical limits are challenged, high-risk conditions are present (e.g. CKD, Dialysis, Pregnancy), or safety filters intercept content. Triggers addition to the doctor review queue.
   - `"Doctor approved"`: **Never emitted by the AI orchestrator.** This badge is awarded exclusively by a verified physician or dietitian via the clinical review portal.
   - `null`: Assigned to offline fallbacks and emergency interventions.
3. **Fail-Closed & Offline Resilience:** If the LLM provider is disabled, times out, exceeds rate limits, or fails, the orchestrator immediately falls back to verified deterministic offline guidance without crashing or exposing raw stack traces. Offline replies strictly carry `trustLabel: null`.
4. **Zero Identity Leakage (HIPAA & DPDP Compliance):** Tool parameters and prompts are strictly stripped of patient IDs, user names, auth tokens, and session credentials.

---

## 2. Architecture & Data Flow

The assistant uses an **Asynchronous Two-Pass Multi-Turn Orchestration Pattern**:

```mermaid
flowchart TD
    User([Patient Query]) --> PreChecks{Pre-Flight Checks}
    
    subgraph Gating ["1. Deterministic Safety Gates"]
        PreChecks --> FastPath{Emergency / SOS?}
        FastPath -- Yes --> EmergencyResp[Emergency Response + SOS Hotline]
        FastPath -- No --> IntentGate{In-Scope Nutrition?}
        IntentGate -- No --> ScopeRefusal[Scope Refusal Guidance]
        IntentGate -- Yes --> HighRiskGate{Eating Disorder / Dialysis?}
        HighRiskGate -- High Risk Eating Disorder --> EDRefusal[Needs Review + Safety Guidance]
        HighRiskGate -- Clinical Query --> DualGates[Dual Consent & Provider Gates]
    end

    subgraph Orchestrator ["2. Two-Pass Orchestrator"]
        DualGates --> PIIRedact[PII Redaction Engine]
        PIIRedact --> Pass1[Pass 1: Tool Execution Turn]
        Pass1 --> Tools[(IFCT 2017 Tool Registry)]
        Tools --> ToolGroundTruths[(Ground Truth Evidence)]
        ToolGroundTruths --> Pass2[Pass 2: Structured Synthesis Turn]
        Pass2 --> RawReply[Structured Model JSON]
    end

    subgraph Verification ["3. Post-Processing & Verification"]
        RawReply --> NumValidator{Number & Script Validator}
        NumValidator -- Ungrounded / Collision --> OfflineFallback[Ungrounded Rejection -> Offline Guidance]
        NumValidator -- Valid Numbers --> OutputFilter[Deterministic Safety Filter]
        OutputFilter --> Allergens{Allergen Interception?}
        Allergens -- Triggered --> FlagReview[Needs Review + Doctor Queue]
        Allergens -- Clean --> FinalResp[Verified Assistant Response]
    end
    
    EmergencyResp --> Store[(Persistence: messages & review_queue)]
    OfflineFallback --> Store
    FinalResp --> Store
    Store --> Client([Patient Chat UI])
```

### Detailed Sequence Diagram

```mermaid
sequenceDiagram
    autonumber
    participant Client as Patient Client
    participant Route as Assistant Route (/api/assistant)
    participant Orch as AssistantOrchestrator
    participant Gate as Gates & PII Redactor
    participant LLM as GeminiProvider (@google/genai)
    participant Tool as NutritionTools (IFCT 2017)
    participant Val as NumberValidator
    participant DB as SQLite DB

    Client->>Route: POST /api/assistant { message: "150g banana calories?" }
    Route->>Orch: processMessage(userId, message, history)
    Orch->>Gate: checkEmergency() & checkIntent()
    Gate-->>Orch: Intent: Food Query (In-Scope)
    Orch->>Gate: redactPII(message, userProfile)
    Gate-->>Orch: Sanitized prompt
    
    Note over Orch,LLM: Pass 1: Tool Discovery
    Orch->>LLM: generateResponse(messages, tools)
    LLM-->>Orch: Tool Call: get_food_nutrition({ food_id: "food-018", grams: 150 })
    Orch->>Tool: execute tool
    Tool->>DB: Query IFCT 2017 (food-018)
    DB-->>Tool: Raw 100g: 105.2 kcal, 306mg K
    Tool-->>Orch: Scaled 150g: 157.8 kcal, 459mg K
    
    Note over Orch,LLM: Pass 2: Synthesis
    Orch->>LLM: generateResponse(messages + toolEvidence, jsonSchema)
    LLM-->>Orch: JSON { replyText: "150g banana has 157.8 kcal", referencedFoodIds: ["food-018"] }
    
    Orch->>Val: validateNutrientNumbers(replyText, toolGroundTruths)
    Val-->>Orch: Status: ACCEPT (157.8 kcal grounded)
    
    Orch-->>Route: AssistantResponse (trustLabel: "AI-generated")
    Route->>DB: Persist messages & audit log
    Route-->>Client: HTTP 200 { reply: "...", trustLabel: "AI-generated" }
```

---

## 3. Subsystem Breakdown

### 3.1. Indian Food Database Engine (`IFCT 2017`)
- **Primary Source:** ICMR - National Institute of Nutrition (NIN) *Indian Food Composition Tables (2017)*.
- **Table Structure:**
  - `559 Verified IFCT Items`: Comprising 542 raw IFCT analytical rows plus 17 portion-mapped whole foods (`food-017` to `food-034` excluding legacy unverified `food-028`). High-precision analytical data across proximate nutrients, minerals (sodium, potassium, phosphorus), vitamins, and dietary fiber.
    - Note on whole food items: `food-026` ("Chicken Breast") and `food-027` ("Salmon") carry `isEstimated = 1` because values represent raw cuts with cooked moisture yield unmeasured. `food-025` ("Boiled Egg") is measured directly from IFCT `M004` (`isEstimated = 0`, `preparationState = "cooked"`).
  - `14 Verified Recipe Estimates`: Clinically composed Indian dishes (e.g. Idli, Sambar, Chicken Curry) scaled from verified raw ingredients. Marked with `isEstimated = 1`, `source = "IFCT_RECIPE_ESTIMATE"`.
  - `129 Legacy Items`: Legacy unverified foods. In accordance with clinical safety invariants, nutrient values are strictly set to `NULL` (`source = "LEGACY_UNVERIFIED"`).
  - **Total Database Rows:** 702 rows (559 IFCT + 14 recipe estimates + 129 legacy unverified = 702).
- **Nutrient Ground Truths (e.g. Banana `food-018`):**
  - Per 100g: 105.2 kcal, 1.2g protein, 23.6g carbs, 0.3g fat, 0.9 mg sodium, 306 mg potassium, 24.3 mg phosphorus.
  - Scaled to 150g: 157.8 kcal, 1.8g protein, 35.4g carbs, 0.45g fat, 1.35 mg sodium, 459 mg potassium, 36.45 mg phosphorus.
- **Nutrient Precision:** Strict NULL constraints on ungrounded items prevent model hallucination on raw versus cooked grains (e.g., separating raw rice `food-001` from cooked rice preparations).

### 3.2. Deterministic Assistant Tool Registry
Six tools exported via `ASSISTANT_TOOL_DECLARATIONS` and executed through `createNutritionTools`:
1. `search_foods({ query, limit })`: Full-text search on verified food names.
2. `get_food_nutrition({ food_id, grams, servings })`: Exact nutrient scaling based on weight or verified serving sizes.
3. `compare_foods({ food_id_1, food_id_2 })`: Side-by-side clinical comparison of two food items.
4. `find_food_alternatives({ food_id, preferences, restrictions })`: Finds clinically suitable food substitutions (e.g. low-potassium alternatives for CKD).
5. `get_patient_dietary_context()`: Context-safe extraction of patient limits (requires consent).
6. `get_approved_diet_plan()`: Retrieves physician-approved dietary regimens.

> [!IMPORTANT]
> **Identity Exclusion Invariant:** All tool schemas strictly forbid `user_id`, `patient_id`, `name`, `token`, or `auth` parameters. Runtime guards enforce this invariant.

### 3.3. Multilingual Number & Script Validator (`numberValidator.ts`)
- **Digit Normalization:** Converts Devanagari numerals (`०-९`) and Kannada numerals (`೦-೯`) to ASCII digits before validation.
- **Precision Tolerance:** Accepts numbers within displayed precision only (e.g., ground truth 24.4 accepts 24 or 24.4; 26 is strictly rejected).
- **Cross-Nutrient Collision Defense:** Prevents numerical transposition (e.g. if a model claims 358 mg of *sodium* when 358 mg is the *potassium* value, it is flagged as a collision and rejected).
- **Unit & Language Coverage:** Recognizes English, Hindi, and Kannada clinical units:
  - English: `kcal`, `calories`, `g`, `grams`, `mg`, `%`
  - Hindi: `कैलोरी`, `ग्राम`, `मिलीग्राम`, `ऊर्जा`, `प्रोटीन`, `पोटेशियम`
  - Kannada: `ಕ್ಯಾಲೊರಿ`, `ಗ್ರಾಂ`, `ಮಿಲಿಗ್ರಾಂ`, `ಪೊಟ್ಯಾಸಿಯಮ್`

### 3.4. Dual Consent & Privacy Gates (`gates.ts`)
- **Gate 1: External Provider Consent Gate (`canCallExternalProvider(userId)`)**:
  - Enforces three mandatory preconditions before any user query or prompt reaches an external LLM:
    1. System-wide AI enablement (`AI_ENABLED === "true"`).
    2. Active, unrevoked patient consent matching the current terms version (`userRepository.hasValidConsent(userId)` where `version === CURRENT_CONSENT_VERSION`, `consented === 1`, and `revoked_at IS NULL`).
    3. Production terms verification (`AI_PROVIDER_TERMS_VERIFIED === "true"`) OR development synthetic override (`NODE_ENV === "development"` and `AI_DEV_SYNTHETIC_DATA === "true"`, strictly whitelisted to synthetic demo accounts `patient-1`, `patient-2`, `patient-3`). Real user accounts (such as `user-4dd1346f...`) are strictly blocked under the dev override.
  - **Consent-Decline & Outdated-Consent Behavior (Offline Guidance Only)**:
    - When a user has not granted consent, has revoked consent, or holds an outdated consent version, `canCallExternalProvider` immediately returns `false`.
    - Zero external provider calls are dispatched (mock/provider call count strictly 0).
    - `canSendPatientContext` returns `false` (`allowContext` stays `false`).
    - The orchestrator routes execution deterministically to `handleOfflineGuidance` with `replyKind: "OFFLINE"`, `trustLabel: null`, `offlineGuidance: true`, and the neutral tag `"Offline guidance"`.
    - Guidance is generated exclusively via local deterministic clinical guidance (`answerFor` in `aiEngine.ts`), ensuring patients who decline AI terms still receive standard, verified dietary guidance safely without data leaving the system.
- **Gate 2: Patient Context Privacy Gate (`canSendPatientContext(userId)`)**:
  - Requires `canCallExternalProvider(userId)` to be `true`.
  - Requires `AI_ALLOW_PATIENT_CONTEXT === "true"`.
  - Requires active patient consent (`userRepository.hasValidConsent(userId)`).
  - When allowed, conditions and allergies are included in prompt synthesis; when disallowed, patient context is completely stripped from prompts.
- **PII Redaction Engine (`redaction.ts`)**:
  - Pre-dispatch sanitization that redacts patient names, phone numbers, email addresses, Aadhaar numbers, and addresses from prompt text and recent conversation turns before external transmission.

### 3.5. LLM Adapter (`GeminiProvider.ts`)
- **SDK:** Google Gemini Official TypeScript SDK (`@google/genai` v3.0.0).
- **Model Support:** Configured for `gemini-3.8-flash`. (Note: `gemini-2.5-flash` is retired and unavailable for newly provisioned Google AI Studio API projects, throwing 404 NOT_FOUND).
- **Key Privacy:** Zero logging of user messages or raw API keys. All thrown errors pass through `sanitizeGeminiError` to replace credential strings with `[REDACTED_API_KEY]`.
- **Global Rate Limiter (`rateLimiter.ts`)**: Process-local sliding window (default 10 RPM) shielding API quota against multi-user traffic spikes.
- **Attempt Budget:** Strict ceiling of 4 HTTP attempts per user message across all orchestrator passes. Single-layer retry backoff with wall-clock deadline enforcement.

---

## 4. Current Verification & Checkpoint Status

| Checkpoint | Scope | Status | Evidence |
| :--- | :--- | :--- | :--- |
| **1a** | Database Schema, Tables & IFCT Importer | **ACCEPTED** | Verified 702 rows, schema constraints, 60 assertions passing |
| **1b** | Emergency Gate, SOS Fast-Path & Clinical Limits | **ACCEPTED** | 11/11 tests passing, sub-10ms response time |
| **1c-i** | Assistant Tools, Unit Conversion & Validator | **ACCEPTED** | 91 named assertions passing |
| **1c-ii-a** | Orchestrator against Mock Provider | **ACCEPTED** | 244 named assertions passing |
| **1c-ii-b** | Additive Migrations & Assistant Route | **ACCEPTED** | 131 route assertions, 3 scratch DBs migrated |
| **1c-iii.1** | Gemini Adapter, Global Rate Limiter & Budget | **ACCEPTED** | 4-attempt budget cutoff, `Retry-After` capped |
| **1c-iii.2** | Contradiction Fixes & Clean Lifecycle | **ACCEPTED** | Process-local limiter, single retry layer |
| **1c-iii.3** | Concrete Q2, Single Extractor, Disk Cleanup | **ACCEPTED** | Physical scratch deletion verified |
| **1c-iii.4** | Wall-Clock Deadlines & PROVIDER_TIMEOUT | **ACCEPTED** | Single retry layer, sanitized errorDetail |
| **1c-iii.5** | Non-Reassuring Fallback & Clinical Enqueue | **ACCEPTED** | Zero nutrient numbers in fallback, CKD bypass removed |
| **1c-iii.6** | HIGH_RISK_FOOD_ADVICE & Invariant Invariants | **ACCEPTED** | 213 assertions passing, offline trustLabel null |
| **Live Smoke** | Mode 1 (List Models) | **ACCEPTED** | Model names discovered without error |
| **Live Smoke** | Mode 2 (Scripted Questions) | **INVESTIGATED** | Diagnosed 404 on retired `gemini-2.5-flash`; updated to `gemini-3.8-flash` |

### Test Suite Summary (All 14 Suites Direct Run Exit Code 0)
1. `testConsent.ts` (Exit 0, 5/5 requirements verified)
2. `testAuthEndpoints.ts` (Exit 0, 3/3 diagnostic checks passed)
3. `testSafetyEventsMigration.ts` (Exit 0, 2/2 groups passed)
4. `testPreparationStateMigrationFallback.ts` (Exit 0, 100% verified)
5. `testEnvConfig.ts` (Exit 0, strict fail-closed tests passed)
6. `testSchema1a.ts` (Exit 0, 60 named assertions)
7. `testDbSetup.ts` (Exit 0, Parts A–H passed)
8. `testEmergencyAndThresholds.ts` (Exit 0, 11 named assertions)
9. `testHttpEndpoints.ts` (Exit 0, 12 comprehensive security tests passed)
10. `testNutritionToolsAndValidator1c.ts` (Exit 0, 91 named assertions)
11. `testAssistantOrchestrator1c2a.ts` (Exit 0, 244 named assertions)
12. `testAdditiveMigrations1c2b.ts` (Exit 0, 3 scratch DBs verified)
13. `testAssistantRoute1c2b.ts` (Exit 0, 131 named assertions)
14. `testGeminiProvider1c3.ts` (Exit 0, 213 named assertions)

---

## 5. Live Smoke Investigation & Diagnosis

During the initial live smoke of Mode 2 (scripted questions), the system safely fell back to deterministic offline guidance and reported `PROVIDER_ERROR` (404 Not Found). A read-only investigation revealed:

1. **Model Retirement:** In newly provisioned Google AI Studio API projects, `gemini-2.5-flash` is retired and returns 404 NOT_FOUND. The supported, current general-purpose model is `gemini-3.8-flash`.
2. **Model Name Prefixing:** The Google GenAI SDK accepts both `gemini-3.8-flash` and `models/gemini-3.8-flash` interchangeably; the prefix was not the root cause of the 404.
3. **Wall-Clock Deadlines:** The Gemini SDK configured timeouts per attempt inside its internal `pRetry` loop. The provider has now been hardened with a top-level `Promise.race` wall-clock abort signal mapped to `PROVIDER_TIMEOUT`.

---

## 6. Next Steps: Checkpoint 1d (UI & Screens)

With the provider timeout refinement, offline fallback text governance, profile-separated smoke test, and offline `trustLabel: null` invariant fully implemented and verified:

1. **Patient Assistant UI (`Assistant.tsx`)**:
   - Modern conversation stream supporting streaming or async updates.
   - Dynamic rendering of trust badges: `AI-generated` (cyan/teal), `Needs review` (amber), `Doctor approved` (green with verified checkmark).
   - Display of neutral tags: `Offline guidance` and `Safety guidance`.
   - **Offline Review Indicator:** Offline replies can carry `trustLabel: null` with `requiresDoctorReview: true`. The UI requires a neutral "sent for review" indicator for this state.
   - Consent modal popup triggering `/api/consent` on onboarding.
2. **Clinical Review Queue Screen (`ReviewQueue.tsx`)**:
   - Doctor dashboard listing flagged assistant responses (`requiresDoctorReview = true`).
   - Action buttons: *Approve* (sets label to `Doctor approved`), *Edit*, or *Revoke*.
   - Doctor notes and audit tracking linked to patient records.
3. **Safety Event Telemetry**:
   - Staff notifications for intercepted emergency and medical refusal events.

---

## 7. Open Clinical & Product Decision Items

1. **Clinician Per-Meal Limits:** Establish validated clinical thresholds for per-meal potassium, phosphorus, sodium, and carbohydrate caps across condition stages (e.g., CKD stage 3 vs. stage 5 hemodialysis).
2. **Diabetes Sugar Threshold Review:** Review the 10g per-meal diabetic sugar threshold. Foods like banana (13.7g sugar per 100g) and mango (11.7g sugar in 1 cup 150g, verified in DB `food-019`) trip `CLINICAL_THRESHOLD_EXCEEDED` against the 10g limit, flagging `Needs review` and enqueueing for physician review. Clinical dietitians should evaluate whether fruit portions require individualized thresholds to balance safety against review-queue volume.
3. **`foods.json` Dashboard Data Source Alignment:** Audit frontend dashboard and swap modal references to ensure all nutritional data is exclusively sourced from the validated SQLite IFCT database rather than legacy static `foods.json` bundles.
4. **Empty-Answer Review-Queue Display:** Support review-queue triage and UI rendering for edge cases where the AI answer is empty or blocked by content safety filters before reaching physician review.
