<div align="center">

# 🌿 Nutronics — Smart Health Companion
**Personalized Wellness Powered by AI, Verified Nutrition Data, and Clinical Oversight**

[![UN SDG 3](https://img.shields.io/badge/UN%20SDG-3%20Good%20Health-4C9F38?style=flat-square&logo=united-nations&logoColor=white)](https://sdgs.un.org/goals/goal3)
[![Node.js](https://img.shields.io/badge/Node.js-22.5%2B-339933?style=flat-square&logo=node.js&logoColor=white)](https://nodejs.org)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.7-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![React](https://img.shields.io/badge/React-18.3-61DAFB?style=flat-square&logo=react&logoColor=black)](https://react.dev/)
[![Express](https://img.shields.io/badge/Express-4.21-000000?style=flat-square&logo=express&logoColor=white)](https://expressjs.com/)
[![SQLite](https://img.shields.io/badge/Database-node%3Asqlite-003B57?style=flat-square&logo=sqlite&logoColor=white)](https://nodejs.org/api/sqlite.html)
[![Architecture](https://img.shields.io/badge/Architecture-Offline--First-0d9488?style=flat-square)](https://github.com/Harshy-cmd/Nutronics)

[Quick Start](#quick-start) • [All Commands](#commands) • [Features](#features) • [Architecture](#architecture) • [Demo Accounts](#demo-accounts) • [API Docs](docs/API.md)

</div>

---

## 📌 Overview

**Nutronics** is an offline-first digital health companion designed to advance **UN Sustainable Development Goal 3 (Good Health & Well-Being)**. Managing chronic conditions—such as Type 2 Diabetes, Hypertension, and Chronic Kidney Disease—demands strict nutritional vigilance and routine symptom tracking, yet patients rarely receive continuous guidance between clinic visits.

Nutronics bridges this divide through an evidence-based **physician-in-the-loop review architecture**. It delivers condition-tailored meal recommendations, medication reminders, biometric logging, and AI nutrition guidance, while keeping all business logic and clinical safety thresholds encapsulated behind an extensible REST API.

---

<a id="quick-start"></a>
## 🚀 Quick Start — Running the Website

### Prerequisites
- **Node.js**: `>= 22.5.0` (required for native `node:sqlite`)
- **npm**: `>= 10.0.0`

### 1. Clone & Install Dependencies
```sh
git clone https://github.com/Harshy-cmd/Nutronics.git
cd Nutronics
npm install
```

### 2. Configure Environment Variables
Copy `.env.example` to `.env` in the project root:

**macOS / Linux (Bash / Zsh):**
```sh
cp .env.example .env
```

**Windows (PowerShell):**
```powershell
Copy-Item .env.example .env
```

> **Tip:** Open `.env` and set `JWT_SECRET` (any secure random string) and optionally `GEMINI_API_KEY` for AI features. To enable one-click demo login buttons on the website, set `VITE_SHOW_DEMO=true`.

### 3. Initialize Database & Nutrition Data
Seed the SQLite schema, demo accounts, and the **ICMR-NIN IFCT 2017** food dataset:
```sh
npm run db:setup
```

### 4. Start the Website & API Server
Launch both the **React frontend** and **Express backend** concurrently:
```sh
npm run dev
```

### 5. Access the Website
Once `npm run dev` is running, open your browser:

| Service | URL | Description |
|---|---|---|
| **Website (Frontend)** | **`http://localhost:5173`** | Main React web application (Patient, Doctor & Admin portals) |
| **API Health Check** | **`http://localhost:4000/api/health`** | Express REST API status endpoint |

> **Need LAN access?** Set `ALLOW_LAN=true` and `VITE_ALLOW_LAN=true` in `.env` to test from other devices on your local network.

---

<a id="commands"></a>
## ⌨️ All Available Commands

### Root Workspace Commands
Run these from the root `Nutronics/` directory:

| Command | Description |
|---|---|
| `npm run dev` | Starts **both** the backend (`4000`) and frontend (`5173`) dev servers concurrently |
| `npm run build` | Compiles TypeScript and builds production bundles for both `server` and `client` |
| `npm run start` | Runs the compiled production backend (`node dist/index.js`) after `npm run build` |
| `npm run lint` | Runs TypeScript type-checking (`tsc --noEmit` / `tsc -b`) across `server` and `client` |
| `npm run db:setup` | Initializes the SQLite database, seeds demo users, and imports IFCT 2017 foods |
| `npm run db:seed` | Seeds (or resets) the database schema and demo user records (`npm run seed` is an alias) |
| `npm run db:import:ifct` | Imports 542 foods + 16 composite dishes from IFCT 2017 *(offline)* |
| `npm run db:import:usda` | Gap-fills Western foods from USDA FoodData Central *(requires `USDA_API_KEY`)* |
| `npm run db:import:openfda` | Fetches drug labels, warnings & RxNorm data *(requires `OPENFDA_API_KEY`)* |
| `npm run db:import:all` | Runs IFCT, USDA, and openFDA importers sequentially |

### Individual Workspace Commands
Run the frontend or backend independently when needed:

| Workspace | Command | Description |
|---|---|---|
| **Client** | `npm run dev --workspace=client` | Starts only the Vite frontend dev server (`http://localhost:5173`) |
| **Client** | `npm run build --workspace=client` | Type-checks and builds the production Vite bundle into `client/dist` |
| **Client** | `npm run lint --workspace=client` | Type-checks client TypeScript files |
| **Client** | `npm run test --workspace=client` | Runs frontend unit tests with Vitest |
| **Server** | `npm run dev --workspace=server` | Starts only the Express API server with hot-reload (`tsx watch`) |
| **Server** | `npm run build --workspace=server` | Compiles server TypeScript into `server/dist` |
| **Server** | `npm run lint --workspace=server` | Type-checks server TypeScript files |
| **Server** | `npm run start --workspace=server` | Starts the compiled Express server (`node dist/index.js`) |

### Production Build & Start
```sh
npm run build
npm run start
```

---

<a id="features"></a>
## ✨ Key Features

- 🥗 **Condition-Aware Nutrition Engine**: Validates dietary choices against clinical limits using 542 foods and 16 composite dishes from the **ICMR-NIN Indian Food Composition Tables (IFCT 2017)** and USDA FoodData Central.
- 🩺 **Doctor-in-the-Loop Oversight**: Patient meal substitutions and AI guidance flag as pending in a dedicated clinical queue for physician review, approval, or notes.
- 🔐 **Dual-Token Authentication**: 15-minute access tokens (`v: 2` claim) paired with rotated 7-day `httpOnly` refresh cookies, single-flight client mutex, 10-second grace window, and automatic session revocation on token reuse.
- 📈 **Biometric & Adherence Trends**: Visualizes blood pressure, glucose, hydration, and care-plan adherence via responsive Recharts graphs.
- ⏰ **Care Reminders & Logging**: Daily medication and water schedules with one-tap status toggles and historical tracking.
- 🚨 **Emergency Protocol**: Single-tap SOS trigger recording incident details and surfacing emergency caregiver contacts.
- 👥 **Multi-Role Portals**: Dedicated, role-scoped interfaces for **Patients**, **Doctors**, and **Administrators**.

---

## 🛠️ Tech Stack

| Layer | Stack |
|---|---|
| **Frontend** | React 18, TypeScript, Vite 6, Tailwind CSS, React Router 6, Recharts, Lucide React |
| **Backend** | Node.js (>=22.5), Express 4, TypeScript, Zod, bcryptjs, google-auth-library, Nodemailer |
| **Database** | Native `node:sqlite` (zero node-gyp native addon compilation; synchronous WAL mode) |
| **Clinical Datasets** | ICMR-NIN IFCT 2017, USDA FoodData Central, openFDA Drug Labels & RxNorm |
| **Security & Auth** | Dual-token rotation, `httpOnly` cookies, SHA-256 token hashing, IP rate limiting, CORS |

---

<a id="architecture"></a>
## 🏛️ System Architecture

```mermaid
graph LR
    subgraph Client ["Client (React 18 + Vite)"]
        UI[Patient / Doctor / Admin UI]
        Mutex[Single-Flight Refresh Mutex]
    end

    subgraph Server ["Server (Express + TypeScript)"]
        Guard[Auth Guards & Rate Limiter]
        Rules[Clinical Nutrition Engine]
        Controller[REST Controllers]
    end

    subgraph Storage ["Data Layer"]
        DB[(node:sqlite)]
        IFCT[(IFCT 2017 Data)]
        Cache[(External API Cache)]
    end

    UI -->|Bearer JWT + httpOnly Cookie| Guard
    Guard --> Controller
    Controller --> Rules
    Rules --> DB
    DB --- IFCT
    Controller -.->|Cached Lookups| Cache
```

---

<a id="demo-accounts"></a>
## 🔑 Demo Accounts

When `VITE_SHOW_DEMO=true` in `.env`, instant demo buttons appear on the login screen. All demo accounts use password: **`Nutronics#2026`** (overridable via `SEED_DEMO_PASSWORD` / `VITE_DEMO_PASSWORD`).

| Role | Email | Clinical Focus |
|---|---|---|
| **Patient** | `aarav.demo@nutronics.org` | Aarav Sharma (68) — Type 2 Diabetes & Hypertension |
| **Patient** | `meera.demo@nutronics.org` | Meera Nair (72) — Chronic Kidney Disease (Stage 3) |
| **Patient** | `kabir.demo@nutronics.org` | Kabir Verma (58) — Cardiovascular Health & Obesity |
| **Doctor** | `priya.doctor@nutronics.org` | Dr. Priya Menon — Internal Medicine & Clinical Nutrition |
| **Admin** | `vikram.admin@nutronics.org` | Vikram Desai — Systems Administrator |

---

## 📁 Project Structure

```
Nutronics/
├── client/                     # Frontend SPA workspace (React + Vite)
│   ├── src/
│   │   ├── components/         # Reusable UI (Stat, Card, Badge, QuickLinks)
│   │   ├── pages/              # Portal views (Patient, Doctor, Admin, Auth)
│   │   ├── api.ts              # Fetch client with single-flight refresh mutex
│   │   └── App.tsx             # Route declarations & role guards
├── server/                     # Backend REST API workspace (Node.js + Express)
│   ├── scripts/                # Data pipelines (IFCT, USDA, openFDA) & test suites
│   ├── src/
│   │   ├── db/                 # Database schema definitions & seeding (node:sqlite)
│   │   ├── middleware/         # JWT validation, role authorization & rate limiting
│   │   ├── routes/             # Modular REST routers (auth, patient, doctor, admin)
│   │   ├── services/           # Nutrition engine, starter data & threshold checks
│   │   └── index.ts            # Server entrypoint and Express middleware chain
├── docs/                       # Technical specifications
│   ├── API.md                  # REST API reference, proxy settings & auth claims
│   └── DATA_SOURCES.md         # Clinical sources, guidelines & safety notes
├── .env.example                # Environment variable template
└── package.json                # Root workspace configuration
```

---

## 🔮 Roadmap

- [ ] **Cross-Platform Mobile App**: Flutter client consuming the existing REST API.
- [ ] **Cloud Database Migration**: PostgreSQL / Supabase adapter for multi-tenant production deployments.
- [ ] **Direct Wearable Telemetry**: Web Bluetooth and Health Connect synchronization for real-time vitals.
- [ ] **Critical Clinical Webhooks**: Automated push/SMS notifications to physicians for abnormal biometrics.

---

## 👨‍💻 Author & Connect

**Harsh Yadav**
- **GitHub**: [@Harshy-cmd](https://github.com/Harshy-cmd)
- **Repository**: [github.com/Harshy-cmd/Nutronics](https://github.com/Harshy-cmd/Nutronics)

---

## ⚠️ Medical Disclaimer

*Nutronics is an engineering demonstration and academic project aligned with UN SDG 3. It is **not a certified medical device** and does not provide clinical diagnosis, medical treatment, or prescription advice. Always consult a qualified physician or healthcare provider for medical advice.*
