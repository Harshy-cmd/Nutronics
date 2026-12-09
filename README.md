<div align="center">

# Nutronics — Smart Health Companion
**Condition-Aware Nutrition, Clinical Oversight, and Real-Time Patient Telemetry**

[![UN SDG 3](https://img.shields.io/badge/UN%20SDG-3%20Good%20Health-5B0F18?style=flat-square&logo=united-nations&logoColor=white)](https://sdgs.un.org/goals/goal3)
[![Node.js](https://img.shields.io/badge/Node.js-22.5%2B-339933?style=flat-square&logo=node.js&logoColor=white)](https://nodejs.org)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.7-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![React](https://img.shields.io/badge/React-18.3-61DAFB?style=flat-square&logo=react&logoColor=black)](https://react.dev/)
[![Express](https://img.shields.io/badge/Express-4.21-0B0B0B?style=flat-square&logo=express&logoColor=white)](https://expressjs.com/)
[![SQLite](https://img.shields.io/badge/Database-node%3Asqlite-003B57?style=flat-square&logo=sqlite&logoColor=white)](https://nodejs.org/api/sqlite.html)

[Quick Start](#quick-start) • [What’s New](#whats-new) • [Features](#features) • [Commands](#commands) • [Architecture](#architecture) • [Demo Accounts](#demo-accounts) • [Docs](docs/API.md)

</div>

---

## Overview

**Nutronics** is an offline-first clinical nutrition and chronic-care platform built for **UN Sustainable Development Goal 3 (Good Health & Well-Being)**. Designed for patients managing Type 2 Diabetes, Hypertension, Chronic Kidney Disease, and Cardiovascular risk, it pairs patient self-tracking and AI nutrition guidance with a **physician-in-the-loop review architecture** and strict role-based portal isolation.

---

<a id="whats-new"></a>
## What’s New

- **Atelier Clinical Design System & Dual-Theme Parity**: Unified design language centered on **Burgundy Wine (`#5B0F18`)**, **Soft Cream (`#F8F1E7`)**, and **Deep Black (`#0B0B0B`)**, featuring self-hosted `Erode` (display) and `Sentient` (body/UI) variable fonts alongside full **Light, Dark, and High-Contrast** mode support and `A / A+ / A++` text scaling.
- **Interactive Clinical Telemetry (Doctor Portal)**: Upgraded `Patient clinical detail` with live, hover-inspectable SVG spline `AreaChart` visualizations (Adherence, Blood Pressure, Glucose with normal-range shading), `7D / 14D / 30D` window switching, and interactive weekly nutrition `StackedBarChart` controls (`Zoomed view` / `Limit scale` and day-level click readouts).
- **Unified 1-Click Notification & Messaging Menus**: Functional notification popovers across **Patient, Doctor, and Admin** portals with unread indicators, category filters (`All`, `Messages`, `Reminders` / `SOS & Alerts`), direct 1-click navigation to AI messages, pending clinical reviews, or patient dossiers, and read-state controls.
- **Stitch Clinical Nutrition Landing Page & Portal Polish**: Rebuilt the public landing experience in `Landing.tsx` from the Nutronics Clinical Nutrition Platform design with `Newsreader` + `Inter` + `JetBrains Mono` typography, Light/Dark theme parity, a 3D-tilt interactive hero preview (`Reminders` / `AI + Doctor` tabs and role demo switcher), a 6-card Care Suite bento grid with live 7-day meal heatmap filters, a burgundy scroll-drawn timeline, and role-isolated workspace cards.
- **Auth & Cloud Sync Upgrades**: Added optional **Firebase / Google Auth** sign-in flows, transactional SMTP email support (password reset & staff email-link OTP), and optional **Supabase** synchronization for user records and encrypted health storage.

---

<a id="quick-start"></a>
## Quick Start

### Prerequisites
- **Node.js**: `>= 22.5.0` (required for native `node:sqlite`)
- **npm**: `>= 10.0.0`

### 1. Install Dependencies
```sh
git clone https://github.com/Harshy-cmd/Nutronics.git
cd Nutronics
npm install
```

### 2. Configure Environment
Copy `.env.example` to `.env` in the repository root:

```sh
# macOS / Linux
cp .env.example .env
```
```powershell
# Windows (PowerShell)
Copy-Item .env.example .env
```

Recommended `.env` values for local development:
- `JWT_SECRET` — any secure random string
- `VITE_SHOW_DEMO=true` — enables one-click demo credential buttons on sign-in
- `GEMINI_API_KEY` *(optional)* — enables live Gemini AI nutrition responses
- `VITE_FIREBASE_*` / `GOOGLE_CLIENT_ID` *(optional)* — enables Google / Firebase login. Local development prefers the Firebase popup; see the [Authentication API notes](docs/API.md#authentication).
- `SUPABASE_*` / `SMTP_*` *(optional)* — enables cloud record sync and transactional email

### 3. Initialize Database & Food Datasets
Seeds schema, demo accounts, and the offline **ICMR-NIN IFCT 2017** food dataset:
```sh
npm run db:setup
```

### 4. Start Frontend & API Server
```sh
npm run dev
```

| Service | URL | Notes |
|---|---|---|
| **Web Application** | `http://localhost:5173` | Landing, Auth, Patient, Doctor & Admin portals |
| **API Health Check** | `http://localhost:4000/api/health` | Express REST API status endpoint |

> For LAN device testing, set `ALLOW_LAN=true` and `VITE_ALLOW_LAN=true` in `.env`.

---

<a id="features"></a>
## Portal Capabilities

### Patient Portal (`/patient/*`)
- **Today Overview**: Adherence score cards, hydration counter, care-plan reminders, and quick biometric summary.
- **Diet Plan**: Condition-validated daily & weekly meal grids (`ICMR-NIN IFCT 2017` + USDA gaps), dish swap picker, and regeneration modal.
- **Progress & Biometrics**: Guided daily check-ins, Recharts trend views, meal/progress photo gallery (with HEIC/JPG processing), and PDF export for physicians.
- **Health Records Vault**: Drag-and-drop or camera capture uploads, automated key-value extraction editor, timeline filtering, and expiring share links with access logs.
- **AI Nutrition Assistant**: Scoped nutrition Q&A with deterministic safety gates, PII redaction, and physician verification badges (`Trusted` / `Pending review`).
- **Reminders, Connected Devices, Profile & SOS**: Daily medication/water tracking, caregiver emergency contacts, accessibility settings, and 1-tap in-app SOS alert logging with mobile dock navigation.

### Doctor Portal (`/doctor/*`)
- **Clinical Roster**: Searchable assigned patient list with adherence rings, condition tags, and pending alert badges.
- **Patient Clinical Detail**: Live `AreaChart` metabolic & adherence telemetry (`7D / 14D / 30D`), interactive `StackedBarChart` (`Calories`, `Sugar`, `Sodium`), SOS event timeline, health records download, and CSV/PDF export.
- **AI Verification Queue**: Filterable physician review desk (`All`, `Pending`, `Flagged`, `Verified`) to approve or annotate AI nutrition replies.
- **Care Guidelines**: Condition-specific dietary thresholds and banned-food protocol references.

### Admin Portal (`/admin/*`)
- **Platform Operations**: System telemetry, live audit feed sync, account provisioning, active/inactive toggles, and doctor-to-patient assignment management.
- **System Settings & Notifications**: Global maintenance banner controls and interactive notification popover linking directly to user records and audit events.

---

## Tech Stack

| Layer | Technologies |
|---|---|
| **Frontend** | React 18, TypeScript 5.7, Vite 6, React Router 6, Tailwind CSS, Recharts, Lucide React, QRCode, Firebase SDK |
| **Backend** | Node.js (>=22.5), Express 4, TypeScript, Zod, bcryptjs, jsonwebtoken, google-auth-library, `@google/genai`, Sharp, Heic-Convert, Nodemailer, Multer |
| **Database & Data** | Native `node:sqlite` (WAL mode), optional Supabase sync, ICMR-NIN IFCT 2017 (542 foods + 16 dishes), USDA FoodData Central, openFDA |
| **Auth & Security** | Dual-token rotation (15m JWT + 7d `httpOnly` refresh cookie), single-flight refresh mutex, SHA-256 token hashing, IP rate limiting, strict role guards |
| **Testing** | Vitest 5 (`happy-dom`), 17 frontend test suites (131 unit & component tests) |

---

<a id="commands"></a>
## Commands

### Workspace Root
| Command | Description |
|---|---|
| `npm run dev` | Starts backend (`4000`) and Vite frontend (`5173`) concurrently |
| `npm run build` | Type-checks and builds production artifacts for `server` and `client` |
| `npm run start` | Runs compiled backend (`server/dist/index.js`) |
| `npm run lint` | Runs TypeScript type-checking across both workspaces |
| `npm run db:setup` | Initializes SQLite schema, demo accounts, and IFCT 2017 foods |
| `npm run db:seed` | Resets/seeds SQLite schema and demo accounts (`npm run seed` alias) |
| `npm run db:import:ifct` | Imports offline IFCT 2017 nutrition database |
| `npm run db:import:usda` | Imports USDA FoodData Central gaps *(requires `USDA_API_KEY`)* |
| `npm run db:import:openfda` | Imports drug label & RxNorm warnings *(requires `OPENFDA_API_KEY`)* |
| `npm run db:import:all` | Runs IFCT, USDA, and openFDA importers sequentially |

### Individual Workspaces
| Workspace | Command | Description |
|---|---|---|
| **Client** | `npm run dev --workspace=client` | Starts Vite dev server (`http://localhost:5173`) |
| **Client** | `npm run lint --workspace=client` | Runs `tsc -b --pretty false` |
| **Client** | `npm run build --workspace=client` | Builds `client/dist` |
| **Client** | `npm run test --workspace=client` | Runs Vitest suite (`vitest run`) |
| **Server** | `npm run dev --workspace=server` | Starts Express server with `tsx watch` |
| **Server** | `npm run lint --workspace=server` | Runs `tsc --noEmit` |
| **Server** | `npm run build --workspace=server` | Compiles server TypeScript into `server/dist` |

---

<a id="architecture"></a>
## System Architecture

```mermaid
graph LR
    subgraph Client ["Client (React 18 + Vite 6)"]
        Portals["Patient / Doctor / Admin UI"]
        Mutex["Single-Flight Refresh Mutex"]
    end

    subgraph Server ["Server (Express + TypeScript)"]
        Auth["JWT + Cookie Guards & Rate Limiter"]
        Engine["Nutrition Thresholds & AI Gates"]
        API["Modular REST Routes"]
    end

    subgraph Data ["Persistence & Datasets"]
        SQLite[("node:sqlite (WAL)")]
        Datasets[("IFCT 2017 / USDA / openFDA")]
        Cloud[("Supabase / Gemini / SMTP (Optional)")]
    end

    Portals -->|"Bearer JWT + httpOnly Cookie"| Auth
    Auth --> API
    API --> Engine
    Engine --> SQLite
    SQLite --- Datasets
    API -.-> Cloud
```

---

<a id="demo-accounts"></a>
## Demo Accounts

When `VITE_SHOW_DEMO=true` is enabled in `.env`, quick-fill buttons appear on the sign-in screen. Default password: **`Nutronics#2026`** *(configurable via `SEED_DEMO_PASSWORD` / `VITE_DEMO_PASSWORD`)*.

| Role | Email | Profile / Clinical Focus |
|---|---|---|
| **Patient** | `aarav.demo@nutronics.org` | Aarav Sharma (68) — Type 2 Diabetes & Hypertension |
| **Patient** | `meera.demo@nutronics.org` | Meera Nair (72) — Chronic Kidney Disease (Stage 3) |
| **Patient** | `kabir.demo@nutronics.org` | Kabir Verma (58) — Cardiovascular Health & Obesity |
| **Doctor** | `priya.doctor@nutronics.org` | Dr. Priya Menon — Internal Medicine & Clinical Nutrition |
| **Admin** | `vikram.admin@nutronics.org` | Vikram Desai — Platform Operations Administrator |

---

## Project Structure

```
Nutronics/
├── client/                         # Frontend SPA (React 18 + Vite 6 + TypeScript)
│   ├── public/fonts/               # Self-hosted Erode & Sentient variable fonts
│   └── src/
│       ├── __tests__/              # 17 Vitest suites (123 tests)
│       ├── auth/                   # Firebase & Google Auth helpers
│       ├── components/             # Shell, BrandMark, charts, diet, healthRecords, progress, doctor, admin
│       ├── hooks/                  # useTheme, useConsent, useAdherenceData
│       ├── pages/                  # Landing, Patient, Doctor, Admin & Auth views
│       └── styles/                 # Atelier tokens (tokens.css) & portal stylesheets (doctor.css, admin.css)
├── server/                         # Backend REST API (Node.js + Express + node:sqlite)
│   ├── scripts/                    # IFCT 2017, USDA, openFDA importers & dish image scripts
│   └── src/
│       ├── config/                 # Runtime config & clinical diet thresholds
│       ├── db/                     # SQLite schema, seed data & domain repositories
│       ├── middleware/             # JWT auth, RBAC, rate limiting & error handling
│       ├── routes/                 # Auth, patient, doctor, admin, assistant, diet, progress & records routes
│       └── services/               # AI orchestrator, safety filters, threshold engine & cloud sync
├── docs/                           # Reference specifications
│   ├── API.md                      # REST endpoints, auth claims & proxy config
│   ├── DATA_SOURCES.md             # Clinical sources & safety notes
│   ├── ai_nutrition_assistant_specification.md
│   └── design-system/              # DESIGN_SYSTEM.md & tokens.json
├── .env.example                    # Environment configuration template
└── package.json                    # Root npm workspace scripts
```

---

## Medical Disclaimer

*Nutronics is an academic and engineering demonstration aligned with UN SDG 3. It is **not a certified medical device** and does not provide clinical diagnosis, medical treatment, or prescription advice. Always consult a qualified physician or licensed healthcare provider before making medical or dietary decisions.*
