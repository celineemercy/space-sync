# Release Notes — `space-sync` `v1.6.0`

**Target Scope:** Backend API (Railway) + Signed Android APK (`mobile` `1.6.0`)  
**Source Branch:** `dev`  
**Previous Release:** `v1.5.0` (`a4f14e6`)

---

## Highlights

### Authentication, Admin & Security Hardening
- **In-app Student / Admin Login & First-Time Admin Setup:** Dedicated role selector on the login screen (`expectedRole` validation) and a one-time in-app setup flow for provisioning the first administrator (`ADMIN_SETUP_TOKEN`).
- **Refresh Token Rotation:** Short-lived JWT access tokens (`JWT_EXPIRES_IN=15m`) paired with rotating mobile refresh tokens (`REFRESH_TOKEN_TTL_DAYS=14`), automatic token refresh on `401`, and server-side revocation on password change or sign-out.
- **Backend Security & Performance Hardening:**
  - Dual-stack `ioredis` (`family: 0`) for Railway private networking, Redis-backed response caching, and fail-closed throttling.
  - Hardened HTTP setup, readiness probe (`GET /api/v1/health/ready` verifying PostgreSQL + Redis), upload validation, and startup writability checks on `DOCUMENT_STORAGE_DIR`.
  - Android cleartext traffic disabled via `./plugins/with-no-cleartext` (`usesCleartextTraffic="false"`).

### Room Workflows & Scheduling
- **Dynamic Check-in QR Codes:** Expiring room check-in QR codes generated on the server and scanned in-app.
- **Waitlist, Temporary Blocks & Early Checkout:** Students can join/claim waitlist offers and check out early; admins can manage temporary room blocks and follow workflow links from the inbox.
- **Campus Timezone Alignment:** Weekly room schedules and reservation reminders stay aligned with `CAMPUS_TIMEZONE` (`Asia/Jakarta`).

### Mobile UI/UX & Localization
- **6-Language Support (i18n):** Bahasa Indonesia (`id`, default), English (`en`), 日本語 (`ja`), 中文 (`zh`), 한국어 (`ko`), and ภาษาไทย (`th`), switchable in Profile and Admin Account.
- **Dark & Light Theme Overhaul:** Unified GitHub/Antigravity-inspired charcoal-slate dark palette (`#0D1117`, `#161B22`, `#1F242C`) and high-contrast light palette across all screens.
- **Brand Splash & Adaptive Icon:** Seamless `#0D1117` splash screen with fade transition and `#032658` adaptive icon.
- **Usability Fixes:**
  - Focused searched-date card + read-only 7-day mini-calendar in Room Details.
  - Red required field asterisks (`*`), explicit sort chips (*Terbaru*, *Kode A–Z*, *Terbesar*) on Saved Rooms, and friendlier copywriting.
  - Android keyboard avoidance fix so bottom form fields remain accessible while typing.
  - Global React Error Boundary and clearer network/HTTP error feedback.

---

## Database Migrations

Railway executes `./node_modules/.bin/prisma migrate deploy` automatically via `preDeployCommand` (`server/railway.json`). This release adds two additive migrations since `v1.5.0`:

1. `20261217000100_room_workflows` — waitlist, temporary room blocks, and workflow fields.
2. `20261218000100_refresh_tokens` — rotating refresh token storage and revocation indexes.

*(Both migrations are additive and safe for rolling back the API service without destructive down-migrations.)*

---

## Deployment Order (Required: Backend-First)

1. **Deploy `server` on Railway** (`Root Directory: server`, `server/railway.json`, 1 replica, Volume mounted at `/app/private-documents`, `RAILWAY_RUN_UID=0`, private PostgreSQL + private Redis).
   - Required env vars: `NODE_ENV=production`, `DATABASE_URL`, `REDIS_URL`, `JWT_SECRET`, `DOCUMENT_STORAGE_DIR=/app/private-documents`, `TRUST_PROXY=1`, `RAILWAY_RUN_UID=0`.
   - Optional env vars: `JWT_EXPIRES_IN=15m`, `REFRESH_TOKEN_TTL_DAYS=14`, `CAMPUS_TIMEZONE=Asia/Jakarta`, `ADMIN_SETUP_TOKEN` (remove after first admin setup), `WAITLIST_ENABLED`, `CHECK_IN_QR_REQUIRED`, `CHECK_IN_QR_SECRET`, `EXPO_ACCESS_TOKEN`.
2. **Verify live API health before building the APK:**
   ```bash
   curl -fsS https://<your-railway-api-domain>/api/v1/health/ready
   # Expected: {"status":"ok","database":"reachable","redis":"reachable"}
   ```
3. **Configure EAS & Build Signed Android APK (`1.6.0`):**
   - Set EAS `preview` env var `EXPO_PUBLIC_API_URL=https://<your-railway-api-domain>/api/v1`.
   - Trigger **GitHub Actions → Build Android APK** on `dev` (or run `eas build --platform android --profile apk` from `mobile/`).
   - *Note:* `mobile-web` is intentionally excluded from this release.

---

## Android Installation & Test Focus

1. Install the signed `v1.6.0` APK on a physical Android device (test both fresh install and upgrade over `v1.5.0`).
2. Verify:
   - Cold start splash transition, app icon, and version `1.6.0`.
   - Default Bahasa Indonesia UI and switching languages in Profile / Admin Account.
   - Dark & Light theme consistency across all tabs.
   - Student login, Admin login toggle, and automatic session refresh.
   - Room search, focused date schedule card, PDF/image permission document upload, and reservation submission.
   - `Bookings` tab (`status=ACTIVE`), `Change password`, `Saved rooms` sort chips, and keyboard scrolling on bottom inputs.
   - Admin approval/rejection, document preview/download, temporary room block, and QR check-in.

## Known Notes
- Native changes (`app.json` splash screen, adaptive icon, `with-no-cleartext`) require installing the freshly built `v1.6.0` APK; OTA updates alone will not apply them.
- Do not include production secrets, JWTs, or signing credentials in release artifacts or Git commits.
