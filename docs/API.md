# Nutronics REST API (v1)

Base URL: `http://localhost:4000/api`. JSON requests use `Content-Type: application/json`; record uploads use `multipart/form-data`. Protected endpoints take `Authorization: Bearer <token>`. Errors use `{ "error": "message" }`.

### Proxy and Environment Configuration

- **Reverse Proxy & Trust Proxy**: The Express app enables `app.set('trust proxy', 1)` so that IP-based rate limiting (`express-rate-limit`) correctly identifies client IPs behind reverse proxies (Nginx, Caddy, Cloudflare, AWS ALB) via the standard `X-Forwarded-For` header.
- **Environment Variables**:
  - `JWT_SECRET`: Secret used to sign and verify JSON Web Tokens. In production (`NODE_ENV=production`), the server refuses to start if this is unset or left as the default placeholder.
  - `GOOGLE_CLIENT_ID`: OAuth 2.0 Client ID for Google Identity Services. Verified server-side with `google-auth-library`.
  - `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`: SMTP configuration for sending transactional password-reset emails via Nodemailer. When unconfigured in development, the reset link is logged to the server console; in production, dev console fallback is strictly disabled.
  - `CLIENT_ORIGIN`: Exact frontend origin (default `http://localhost:5173`) used by CORS with `credentials: true`.
  - `DATABASE_PATH`: Relative or absolute path to the SQLite database file.
  - `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`: Enable the authoritative user directory. Admin user lists refresh from `public.users`; removed accounts with no linked local records are removed from the cache, while accounts with linked records are deactivated so history is preserved.
  - `SUPABASE_USER_SYNC_INTERVAL_MS`: User-directory refresh interval (default 5000 ms, minimum 2000 ms, maximum 60000 ms).
  - Before enabling account deletion on an existing Supabase project, apply [`server/migrations/20261209_supabase_user_delete_retention.sql`](../server/migrations/20261209_supabase_user_delete_retention.sql) once. It preserves notification history without a user link and revokes refresh tokens on account deletion.

## Authentication

All auth tokens have a 15-minute access lifetime and carry version claim `v: 2` (legacy 7-day tokens without this claim are automatically rejected with 401). Refresh tokens are stored hashed (SHA-256) server-side and issued as `httpOnly`, `SameSite=Lax`, `Path=/api/auth`, `Secure` (in production) cookies with automatic rotation and token reuse detection.

| Method | Endpoint | Access | Rate Limit | Purpose |
|---|---|---|---|---|
| POST | `/auth/login` | Public | 15 / 15m | Email/password login; returns 15m access token and sets refresh cookie |
| POST | `/auth/register` | Public | 10 / hr | Register new PATIENT account; returns access token and sets refresh cookie |
| POST | `/auth/google` | Public | Default | Verify Google ID token; link PATIENT account or create new PATIENT account |
| POST | `/auth/refresh` | Public (cookie) | Default | Rotate refresh token cookie and receive fresh 15m access token |
| POST | `/auth/logout` | Public (cookie) | Default | Revoke refresh token in database and clear refresh cookie |
| POST | `/auth/forgot-password` | Public | 5 / 15m | Request password reset email (30m token); generic response prevents enumeration |
| POST | `/auth/reset-password` | Public | 10 / 15m | Reset password with single-use token; revokes all active refresh tokens |
| GET | `/auth/me` | Signed in | Default | Retrieve current authenticated user profile (`safeUser`) |

## Patient endpoints

All `/patient/*` routes require a patient token. Patient-specific data is scoped to the signed-in account.

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/patient/dashboard` | Dashboard, reminders, today's verified meals |
| GET | `/patient/diet` | Weekly meals and local food options |
| POST | `/patient/diet/swap` | `{mealId, foodId}`; marks new recommendation pending review |
| GET/POST | `/patient/reminders` | List or create reminder `{label, kind, time}` |
| PATCH/DELETE | `/patient/reminders/:id` | Mark done/snooze or delete |
| GET/POST | `/patient/progress` | Read history or save today's vitals and notes |
| GET | `/patient/assistant/history` | Saved assistant conversation |
| POST | `/patient/assistant/ask` | `{question}`; returns structured guidance and review state |
| GET/POST | `/patient/records` | List or upload a record (`file`, optional `name`, `category`, max 5 MB) |
| GET/DELETE | `/patient/records/:id/download`, `/patient/records/:id` | Download or remove an owned record |
| GET/PATCH | `/patient/profile` | Read or update profile/settings |
| GET/POST/DELETE | `/patient/contacts` | List (from profile), add or remove emergency contacts |
| GET/PATCH/POST | `/patient/devices` | List, pair/unpair, or sync simulated device readings |
| GET/PATCH | `/patient/notifications` | List or mark notifications read |
| POST | `/patient/sos` | Record an SOS event and return saved contacts |

## Doctor endpoints

All `/doctor/*` routes require a doctor token.

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/doctor/dashboard` | Assigned patient summaries and review count |
| GET | `/doctor/patients/:id` | Patient dossier, trends, records, and SOS history |
| GET | `/doctor/verification-queue` | Pending assistant recommendations |
| PATCH | `/doctor/verification-queue/:id` | `{status: "VERIFIED"|"REJECTED", answer?, doctorNote?}` |
| GET | `/doctor/guidelines` | Editable condition guidance |
| PUT | `/doctor/guidelines/:condition` | Save numeric limits and condition rules |

## Admin and shared endpoints

All `/admin/*` routes require an admin token.

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/admin/stats` | Account, SOS, verification, and activity metrics |
| GET | `/admin/users?role=ALL&search=` | Search and filter users |
| PATCH | `/admin/users/:id` | Any of `{name, email, role, active, googleId}`; account details sync to Supabase when the matching row exists |
| GET/PUT | `/admin/config` | Read or update feature settings |
| POST | `/admin/lookup` | Live-data lookup with local fallback |
| GET | `/shared/foods?q=` | Curated foods |
| GET | `/shared/medicines` | Curated medicines |
| GET | `/shared/guidelines` | Current saved guidelines |
| GET | `/health` | Service health check |

Every clinical and nutrition response includes the disclaimer: “General guidance, not a substitute for professional medical advice.” The API is designed to keep business rules server-side for future Flutter clients. SOS and device integrations are simulations in this build.
