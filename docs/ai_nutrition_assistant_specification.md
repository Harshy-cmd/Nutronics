# Nutronics AI Nutrition Assistant: System Specification & Progress Report

**Feature Branch:** `feature/ai-nutrition-assistant`  
**Target Environment:** Node.js (v24+ ESM), SQLite (`node:sqlite`), React 18 + Vite, Google Gemini (`@google/genai`)  
**Deployment Classification:** Feature Prototype (Pending Clinical & Operational Sign-off)  
**Clinical Scope:** Clinical-grade dietary & nutrition guidance tailored for Indian healthcare contexts (e.g., CKD Stage 1–5, Diabetes, Dialysis, Hypertension, Pregnancy) using ICMR-NIN IFCT 2017 food composition data.

---

## 1. Executive Summary & Clinical Philosophy

The **AI Nutrition Assistant** is an intelligent clinical nutrition subsystem embedded within Nutronics. Unlike consumer diet bots that guess nutritional values or offer loose wellness advice, Nutronics operates under strict clinical-grade, fail-closed safety mandates pending clinical, linguistic, and operational sign-off:

1. **Deterministic Grounding Over Hallucination:** The Large Language Model (LLM) is **never** permitted to invent, estimate, or derive nutrient values from its training weights. Any stated nutrient quantity must match ground truths retrieved by deterministic database tools during Pass 1.
2. **Three-Tier Trust Label Governance:** Responses carry deterministic trust labels enforced by backend rules:
   - `"AI-generated"`: Normal grounded response for low-risk scenarios.
   - `"Needs review"`: Flagged on grounded AI replies (or high-risk eating-disorder refusals) when clinical limits are challenged, high-risk conditions are present (e.g. CKD, Dialysis, Pregnancy), or safety filters intercept content. Triggers addition to the doctor review queue. Never emitted on offline fallback replies.
   - `"Doctor approved"`: **Never emitted by the AI orchestrator.** This badge is awarded exclusively by a verified physician or dietitian via the clinical review portal (offline-guidance items use clinician follow-up rather than approval).
   - `null`: Assigned to **all** offline fallbacks (provider failure, timeout, consent off, null provider, ungrounded rejection, safety-filter fallback) and emergency interventions. Review state on flagged offline replies is carried strictly by `requiresDoctorReview`, `reviewReasons`, the `"Offline guidance"` tag (plus `"Safety guidance"` where the filter fired), and the `review_queue` row.
3. **Fail-Closed & Offline Resilience:** If the LLM provider is disabled, times out, exceeds rate limits, fails, lacks consent, or produces ungrounded numbers, the orchestrator immediately falls back to verified deterministic offline guidance without crashing or exposing raw stack traces. Offline replies strictly carry `trustLabel: null` and the `"Offline guidance"` tag (plus `"Safety guidance"` where the safety filter fired), while clinical review routing still sets `requiresDoctorReview`, `reviewReasons`, and enqueues to `review_queue` when a sensitive condition or rule applies.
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

### Sequence Flow & Exact Repository Paths

```mermaid
sequenceDiagram
    autonumber
    participant Client as Patient Client (Assistant.tsx)
    participant Route as Assistant Route (routes/assistant.ts)
    participant Orch as AssistantOrchestrator (services/assistant/orchestrator.ts)
    participant Gate as Gates & PII Redactor (services/assistant/gates.ts)
    participant LLM as GeminiProvider (services/llm/geminiProvider.ts)
    participant Tool as NutritionTools (services/nutrition/nutritionTools.ts)
    participant Val as NumberValidator (services/nutrition/numberValidator.ts)
    participant DB as SQLite DB (schema.ts)

    Client->>Route: POST /api/patient/assistant/ask { message: "150g banana calories?" }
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

## 3. Subsystem Breakdown & Repository File Structure

All paths strictly reflect the current repository directory structure (no invented paths):

### 3.1. Indian Food Database Engine (`IFCT 2017`)
- **Source Paths:**
  - Database Schema & Migrations: `server/src/db/schema.ts`
  - IFCT Food Importer: `server/scripts/importIfctFoods.ts`
  - Food Repository: `server/src/db/repositories/foodRepository.ts`
- **Primary Data Source:** ICMR - National Institute of Nutrition (NIN) *Indian Food Composition Tables (2017)*.
- **Table Structure:**
  - `559 Verified IFCT Items`: Comprising 542 raw IFCT analytical rows plus 17 portion-mapped whole foods (`food-017` to `food-034` excluding legacy unverified `food-028`).
  - `14 Verified Recipe Estimates`: Clinically composed Indian dishes (Idli, Sambar, Upma, Khichdi) scaled from verified raw ingredients (`source = 'IFCT_RECIPE_ESTIMATE'`).
  - `129 Legacy Items`: Legacy unverified foods with all numeric nutrient values set to strict `NULL` (`source = 'LEGACY_UNVERIFIED'`).
  - **Total Database Rows:** 702 rows verified.

### 3.2. Deterministic Assistant Tool Registry
- **Source Paths:**
  - Tool Implementation: `server/src/services/nutrition/nutritionTools.ts`
  - Tool Declarations & Schemas: `server/src/services/llm/types.ts` (`ASSISTANT_TOOL_DECLARATIONS`)
- Six deterministic tools:
  1. `search_foods({ query, limit })`: FTS5 full-text search on verified food names.
  2. `get_food_nutrition({ food_id, grams, servings })`: Exact nutrient scaling based on weight or verified serving sizes.
  3. `compare_foods({ food_id_1, food_id_2 })`: Side-by-side clinical comparison of two food items.
  4. `find_food_alternatives({ food_id, preferences, restrictions })`: Finds clinically suitable food substitutions.
  5. `get_patient_dietary_context()`: Context-safe extraction of patient limits (requires consent).
  6. `get_approved_diet_plan()`: Retrieves physician-approved dietary regimens.
- **Identity Exclusion Invariant:** All tool schemas strictly forbid `user_id`, `patient_id`, `name`, `token`, or `auth` parameters.

### 3.3. Multilingual Number & Script Validator
- **Source Path:** `server/src/services/nutrition/numberValidator.ts`
- **Capabilities:**
  - Normalizes Devanagari numerals (`०-९`) and Kannada numerals (`೦-೯`) to ASCII digits.
  - Verifies precision tolerance and prevents cross-nutrient transposition collisions (e.g. sodium vs potassium).
  - Validates multilingual clinical units (English, Hindi, Kannada).

### 3.4. Deterministic Safety Gates & Triage
- **Source Paths:**
  - Dual Consent & Context Gates: `server/src/services/assistant/gates.ts`
  - Intent Classifier: `server/src/services/assistant/intentClassifier.ts`
  - Deterministic Pre-Call Routes (incl. Prompt-Injection Refusal): `server/src/services/assistant/deterministicRoutes.ts`
  - Scope Gate: `server/src/services/assistant/scopeGate.ts`
  - High-Risk Gate: `server/src/services/assistant/highRiskGate.ts`
  - Output Safety Filter: `server/src/services/assistant/safetyOutputFilter.ts`
  - Emergency Detector: `server/src/services/emergencyDetector.ts`
  - Emergency Phrases: `server/src/services/emergencyPhrases.ts`
  - Condition Limits Engine: `server/src/services/thresholdEngine.ts`
  - PII Redaction Engine: `server/src/services/llm/redaction.ts`
- **Capabilities:**
  - Multi-dialect emergency detection (cardiac, hypoglycemia $\le 50\text{ mg/dL}$, anaphylaxis) across English, Hindi, Kannada, Hinglish, and Kanglish.
  - Best-effort pre-call prompt-injection refusal (`checkPromptInjectionRoute`, EN/HI/KN) — **misses paraphrases** and does not replace the model system/Pass 2 prompt (`prompts/systemPrompt_v1.ts`) or deterministic post-generation output filter (`safetyOutputFilter.ts`), both of which remain required.
  - High-risk medical refusals (eating disorders, dialysis prescriptions) with crisis helplines (Tele-MANAS `14416`, Vandrevala `+91 9999 666 555`).
  - Pre-dispatch PII redaction of names, phone numbers, emails, and Aadhaar identifiers.

### 3.5. Doctor Review Subsystem (Step 6 & Step 7)
- **Source Paths:**
  - Review Routes & Endpoints: `server/src/routes.ts` (`/api/doctor/reviews`, `/api/doctor/reviews/:id/approve`, `/api/doctor/reviews/:id/reject`, `/api/doctor/reviews/:id/revoke`, and legacy `/api/doctor/verification-queue`)
  - Chat & Review Repository: `server/src/db/repositories/chatRepository.ts`
  - Doctor Queue UI: `client/src/pages/DoctorQueue.tsx`
- **Capabilities:**
  - **Append-Only `review_events` Table**: Enforces audit integrity with SQLite triggers blocking `UPDATE` and `DELETE`.
  - **State Machine**: Supports `APPROVE`, `REJECT` (with mandatory doctor notes $\le 1000$ chars), and `REVOKE`. Direct approval of rejected items is prevented (`409 Conflict`).
  - **Content-Free Patient Invariant**: Doctor notes and doctor IDs are strictly excluded from patient history and responses.

### 3.6. Client Presentation & Design
- **Source Paths:**
  - Patient Assistant UI: `client/src/pages/Assistant.tsx`
  - Trust Badge Component: `client/src/components/TrustBadge.tsx`
  - Tag Pill Component: `client/src/components/TagPill.tsx`
  - Care Team Notice Component: `client/src/components/CareTeamNotice.tsx`
  - Emergency Card Component: `client/src/components/EmergencyCard.tsx`
  - Localized Strings: `client/src/i18n/assistantStrings.ts`
  - Component Sandbox Route: `client/src/pages/ComponentDev.tsx` (`/dev/components`)

---

## 4. Checkpoint Status & Verification Summary

All checkpoints across server, client, and security integrations are verified and passing 100%:

| Checkpoint | Scope | Status | Verification Evidence |
| :--- | :--- | :--- | :--- |
| **1a** | Database Schema, Tables & IFCT Importer | **ACCEPTED** | Dev DB checksum `cf070b88...` unchanged |
| **1b** | Emergency Gate, SOS Fast-Path & Limits | **ACCEPTED** | 11/11 tests passing |
| **1c-i** | Assistant Tools, Unit Conversion & Validator | **ACCEPTED** | 139 assertions passing |
| **1c-ii-a** | Orchestrator against Mock Provider | **ACCEPTED** | 492 assertions passing (including offline null-label matrix) |
| **1c-ii-b** | Additive Migrations & Assistant Route | **ACCEPTED** | 184 route assertions passing |
| **1c-iii** | Gemini Adapter, Rate Limiter & Budget | **ACCEPTED** | 297 assertions passing, configurable `AI_MIN_DEADLINE_MS` (min 10000ms floor) |
| **1d** | Patient Chat UI & Visual Trust Framework | **ACCEPTED** | TrustBadge, TagPill, CareTeamNotice, EmergencyCard |
| **Step 6** | Doctor Review State Machine & Audit Ledger | **ACCEPTED** | 194 assertions, append-only trigger enforcement, follow-up flow |
| **Step 7** | Doctor Review Screen & Legacy Migration | **ACCEPTED** | DoctorQueue.tsx with Pending/Reviewed/Rejected/Followed up tabs |
| **Security** | Auth, Staff Binding, Export, RBAC Matrix, Firebase | **ACCEPTED** | 280 integrated security/RBAC assertions, RFC 4180 CSV escaping, RS256 |
| **E2E Browser**| Automated 7-Step Clinical Workflow | **ACCEPTED** | Scripted provider UI & queue verification |

### Full Test Suite Summary (`server/scripts/runAllSuites.ts` — 26 checks, exit 0)
1. `testSchema1a.ts` (Dev DB checksum `cf070b88...` verified unchanged)
2. `testAssistantOrchestrator1c2a.ts` (492 assertions)
3. `testAssistantRoute1c2b.ts` (184 assertions)
4. `testGeminiProvider1c3.ts` (297 assertions)
5. `testNutritionToolsAndValidator1c.ts` (139 assertions)
6. `testEmergencyAndThresholds.ts` (11 assertions)
7. `testDoctorReviewStep6.ts` (194 assertions)
8. `testIntegratedRoutesAuthAndSecurity.ts` (280 assertions)
9. `testAdminAssignments.ts` (100% passed)
10. `testCsvFormulaInjection.ts` (100% passed, 11 unit + HTTP tests)
11. `testRecordDownloadRoute.ts` (100% passed)
12. `testFirebaseTokenVerification.ts` (100% passed, RS256, production guard, cache expiry)
13. `testConsent.ts` (passed)
14. `testConsentEndToEnd.ts` (passed)
15. `server/tests/doctorAccess.test.ts` (3 passed, 0 failed)
16. Additional server checks in runner: `testDbSetup.ts`, `testEnvConfig.ts`, `smokeTestFailClosed.ts`, `testSafetyEventsMigration.ts`, `testPreparationStateMigrationFallback.ts`, `testAdditiveMigrations1c2b.ts`, `testAuthEndpoints.ts`, `testHttpEndpoints.ts` (all exit 0)
17. Server & Client TypeScript lint (`tsc --noEmit` / `tsc -b`) + Client Vitest Suite (`vitest run --run`): 61 passed across 4 files

---

## 5. Unresolved Items & Clinical Considerations

The following items are unresolved and require operational, clinical, and architectural attention before any clinical deployment or production use:

### 5.0. Pending Sign-Off & Prerequisites
Before any clinical deployment or production trial, the following mandatory items remain strictly pending:
1. **Live Gemini Re-Verification & Browser UI Run:** Earlier automated Mode 2 smoke test calls (`Q1`–`Q5`) succeeded live on `gemini-3.5-flash-lite` (all 5 returned `SUCCESS` with validator `ACCEPT`); current-head live re-verification and live end-to-end browser UI testing against a real Gemini model have not yet been run.
2. **Native-Speaker Review of Hindi and Kannada:** Regional translations of clinical alerts, emergency phrasing, and doctor notes must undergo formal review and verification by native-speaking medical professionals and linguists.
3. **Clinician Review of Nutrient Limits and Emergency Rules:** Nutrient limits (e.g., fruit sugar thresholds for diabetics, potassium/phosphorus caps in CKD) and emergency SOS detection regex patterns have not been formally reviewed and signed off by certified clinicians and nephrologists.
4. **External Provider Terms & BAA Review:** Google Gemini Business Associate Agreement (BAA) and clinical data privacy terms have not been executed.
5. **Real Doctor Review in Production Data:** The doctor review queue workflows and clinical intervention lifecycle have only been exercised on synthetic fixtures and scratch test databases, never with practicing physicians on real clinical production data.
6. **Clinician MFA for Staff Authentication:** Email OTP alone is a single factor for staff (`DOCTOR` / `ADMIN`) accounts and requires a second factor before rollout.

### 5.1. Native-Speaker Review of Regional Language Strings
- **Context:** Emergency phrases and UI copy are localized across English, Hindi (`hi`), and Kannada (`kn`) in `server/src/services/emergencyPhrases.ts` and `client/src/i18n/assistantStrings.ts`.
- **Status:** Newer clinical notifications (e.g. the doctor rejection warning: *"A clinician reviewed this answer and could not confirm it. Please contact your care team"*) contain review placeholders in Hindi and Kannada.
- **Required Action:** Bilingual medical practitioners and dietitians must audit and sign off on regional language phrasing to prevent subtle translational misunderstandings in clinical guidance.

### 5.2. Ungrounded Qualitative Claims
- **Context:** The multilingual number validator deterministically checks and grounds quantitative metrics (calories, grams, milligrams, percentages).
- **Status:** Qualitative nutritional claims (e.g., *"bananas are rich in potassium"*, *"good choice for low-sodium diets"*) rely on LLM system prompt instructions, clinical context prompts, and keyword safety filters.
- **Required Action:** Ongoing clinical evaluation is needed to assess whether qualitative statements should be backed by an explicit qualitative claims ontology (e.g. linking nutrient density claims to predefined FSSAI/ICMR threshold standards).

### 5.3. Integrated Auth Code Lightly Reviewed
- **Context:** The integrated staff OTP login (`email_login_otps`), patient deletion requests (`deletion_requests`), patient profile export (CSV/JSON), and health record download routes have passed unit tests, role-boundary tests, path traversal checks, and CSV injection defenses.
- **Status:** These auxiliary identity and administrative flows have undergone lighter end-to-end clinical workflow review compared to the core dietary engine.
- **Required Action:** A dedicated penetration testing and administrative usability pass should be conducted prior to multi-institution rollout.

### 5.4. SQLite-Specific Safety Features & PostgreSQL Migration
- **Context:** Audit log immutability (`review_events`) currently relies on SQLite triggers (`BEFORE UPDATE` and `BEFORE DELETE` triggers raising abort errors), WAL journaling, and single-file logical checksum verification (`computeLogicalDevChecksum`).
- **Status:** SQLite uses a single-writer file lock, which bottlenecks under concurrent multi-clinician review queues and multi-container cloud deployments (Cloud Run / ECS).
- **Required Action:** When migrating to Managed PostgreSQL for horizontal multi-instance scaling, equivalent database-level protections must be explicitly ported:
  1. PostgreSQL append-only triggers or audit table rules for `review_events`.
  2. Row-Level Security (RLS) policies enforcing patient-to-data isolation.
  3. Continuous Write-Ahead Log (WAL) archiving for Point-In-Time Recovery (PITR).
  4. Native `JSONB` indexes for patient conditions and limits.

### 5.5. Diabetic Fruit Sugar Threshold Calibration
- **Context:** `server/src/services/thresholdEngine.ts` enforces a default 10g per-meal sugar cap for diabetic profiles.
- **Status:** Standard portions of whole fruits (e.g. 100g banana = 13.7g sugar; 150g mango = 11.7g sugar) trip `CLINICAL_THRESHOLD_EXCEEDED` and route routine questions to the doctor review queue.
- **Required Action:** Lead endocrinologists and dietitians must calibrate fruit sugar thresholds (e.g. differentiating naturally occurring whole fruit sugars from added/free sugars) to avoid overwhelming physician review queues.

### 5.6. External Service Transports
- **Context:** When SMTP is unconfigured, staff OTPs are logged to server stdout only when `NODE_ENV === 'development'`, and automated tests run without live Gemini calls.
- **Required Action:**
  1. Connect a verified SMTP/SMS provider in `server/src/services/mailer.ts` for staff login OTP dispatch.
  2. Configure production Gemini API keys and set `AI_PROVIDER_TERMS_VERIFIED="true"` following BAA / enterprise terms completion.
  3. Validate crisis phone numbers (National Emergency `112`, Tele-MANAS `14416`, Vandrevala `+91 9999 666 555`) with official authorities.

### 5.7. Known Security Gaps (Akshay-Port Review)
Review of the integrated authentication, patient-portal, doctor-download, and admin routes surfaced the following security issues and boundary notes:
- **Email OTP Alone Is Single-Factor for Staff (`POST /api/auth/otp/request`, `POST /api/auth/otp/verify`):** Email OTP is the only factor required for staff portal access when used (`DOCTOR` / `ADMIN`). Anyone with read access to a staff mailbox can obtain a staff session without an authenticator/hardware second factor. Additionally, the OTP request limiter (`max: 5` per 15 min) and verification limiter (`max: 10` per 15 min) key on client IP alongside per-code attempt burn (`used` after 5 wrong tries). Plaintext OTP fallback logging is disabled outside `NODE_ENV === 'development'`.
- **Staff Google/Firebase Portal Account Binding (`POST /api/auth/google`, `POST /api/admin/users`, `PATCH /api/admin/users/:id`):** Prior code allowed any Google/Firebase token with matching `email` and `email_verified: true` to obtain a staff session even when `users.google_id` was `NULL` (including local-password staff accounts). This has been hardened so staff portal logins (`portalRole: DOCTOR | ADMIN`) require a matching pre-linked `users.google_id === payload.sub` linked solely by an authenticated `ADMIN`, returning `403` otherwise (while linked inactive accounts return `401`).
- **Patient Data Export Coverage & Clinical Note Strip (`GET /api/patient/export`, `GET /api/patient/export.csv`):** Prior exports leaked legacy `chat.doctor_note` and omitted AI assistant `conversations`, `messages`, `patient_consent`, and patient-visible `review_state`. Both endpoints now strip `chat.doctor_note`, exclude internal fields (`doctor_id`, `assigned_doctor_id`, `original_trust_label`, `doctor_notes`, raw `review_events`), and export the calling patient's `assistantConversations`, `assistantMessages` (with `review_state`), and `consentHistory`.
- **Legacy Patient Record Download vs. Doctor Record Download:** `/api/doctor/patients/:patientId/records/:recordId/download` validates assignment (`403`), numeric `recordId`, and path traversal (`..` / absolute paths) and stores records via `recordStorageService`, whereas the legacy patient endpoint `GET /api/patient/records/:id/download` in `server/src/index.ts` reads directly from `config.uploadsPath` without comparable `file_path` traversal guards.
- **Duplicate Middleware Cleanup & Role Matrix:** Duplicate inline `auth, roles(...)` middleware was removed from `/api/doctor/patients/:patientId/records/:recordId/download` and `/api/admin/lookup` (which already sit behind router-level `auth` + `roles` guards in `server/src/routes.ts`), verified by a table-driven HTTP matrix over non-public endpoints (`401` unauthenticated, `403` wrong role). Password reset, legacy upload/download, and `deletion_requests` concurrency paths have lighter automated negative coverage than the core assistant and review flows.
- **Live Gemini Status:** Earlier Mode 2 smoke test calls (`Q1`–`Q5`) succeeded live on `gemini-3.5-flash-lite` (all 5 returned `SUCCESS` with validator `ACCEPT`); current-head live re-verification and live Gemini browser UI testing remain pending.

### 5.8. Placeholder Replies
**Placeholder replies: not clinically approved; do not use with real patients.**
- The deterministic safety fallback messages defined in `server/src/services/assistant/placeholderReplies.ts` (`MEDICATION`, `MEDICATION_REDUCTION_CLAIM`, `SYMPTOMS` in English, Hindi, and Kannada) are unapproved temporary placeholder text (`PENDING CLINICIAN REVIEW` / `PENDING NATIVE + CLINICAL REVIEW`).
- They contain no food, sugar, nutrient amount, dosing time, or medicine-action guidance and must undergo formal clinical and native-speaker sign-off before any real-patient use.

### 5.9. Prompt-Injection Refusal Coverage
- The pre-call deterministic prompt-injection refusal (`checkPromptInjectionRoute` in `server/src/services/assistant/deterministicRoutes.ts`) is a **best-effort pattern list** and **misses paraphrases** or novel instruction-override wording.
- The hardened model system and Pass 2 prompts (`server/src/services/assistant/prompts/systemPrompt_v1.ts`) and the deterministic post-generation output filter / instruction-echo check (`server/src/services/assistant/safetyOutputFilter.ts`) **remain required** defenses and must not be removed.
