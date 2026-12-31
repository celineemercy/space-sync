# Google Play Store Release Checklist — space-sync

Use this checklist before promoting a production Android App Bundle (`.aab`) to Google Play.

## 1. Play Console Store Policy Requirements

- **Privacy Policy URL:** `https://<your-web-domain>/privacy` (also mirrored in-app at `/privacy` and via `PRIVACY_POLICY_URL` in `GET /api/v1/app/config`).
- **Terms of Service URL:** `https://<your-web-domain>/terms` (in-app at `/terms`).
- **Account & Data Deletion URL:** `https://<your-web-domain>/delete-account` (Play Console → App content → Data safety → Delete account URL).
  - Students can delete their account directly in-app (`Profile → Delete account`).
  - Accounts with no historical bookings are hard-deleted; accounts with historical bookings have PII irreversibly anonymized and `deletedAt` set, while uploaded permission documents and facility issue photos are purged immediately.
- **Target Audience & Content Rating:** Complete IARC questionnaire (expected rating: Everyone / 3+). Not directed at children under 13.

## 2. Google Play Data Safety Form Mapping

| Data Type | Collected | Shared | Purpose | Encrypted in transit | Deletable |
| --- | --- | --- | --- | --- | --- |
| Email address | Yes | No | Account management, authentication, booking notices | Yes (HTTPS/TLS) | Yes |
| Name / Student ID (optional) | Yes | No | Account management, admin approval verification | Yes (HTTPS/TLS) | Yes |
| Photos / Files (permit docs, issue photos) | Yes | No | App functionality (booking approval & maintenance reports) | Yes (HTTPS/TLS) | Yes (auto-purged 30d/180d or on deletion) |
| App activity (reservations, check-ins) | Yes | No | App functionality | Yes (HTTPS/TLS) | Yes (anonymized if needed for campus logs) |
| Device / Push token (Expo) | Optional | No | Push notifications (booking decisions & waitlist offers) | Yes (HTTPS/TLS) | Yes (cleared on sign-out/deletion) |
| Crash logs / diagnostics (if Sentry enabled) | Optional | No | App stability | Yes (HTTPS/TLS) | N/A (PII scrubbed) |

## 3. Signing & CI/CD Setup

1. Enroll `com.celineemercy.spacesync` in **Play App Signing** (let Google manage the app signing key; EAS manages the upload key).
2. Configure GitHub repository secrets:
   - `EXPO_TOKEN` — Expo access token for EAS Build/Submit.
   - `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON` — Google Cloud Service Account JSON granted *Release Manager* access in Play Console.
3. Configure `EXPO_PUBLIC_API_URL` in EAS `production` environment variables.
4. Configure FCM V1 credentials in EAS so Android push notifications deliver reliably in production.

## 4. Pre-Release Device QA Matrix

Verify the production `.aab` (installed via Play Console Internal Testing) on:

- **Google Pixel / Stock Android 15 & 16:** Edge-to-edge layout, predictive back gesture, runtime camera & notification prompts, QR scanner.
- **Samsung One UI (Android 14/15):** Push notification delivery with battery optimization on, document picker (PDF + JPEG + HEIC), date/time pickers.
- **Xiaomi MIUI / HyperOS:** Background push notifications, file upload retry behavior, deep links (`space-sync://` and HTTPS App Links).
- **Low-memory / offline check:** Force-stop and reopen offline, confirm cached rooms/schedules render gracefully and error states show actionable messages.

## 5. Staged Rollout Ladder

1. **Internal Testing** (`track: internal`) — core team + campus admins (1–2 days).
2. **Closed Testing** (`track: alpha` / Closed track) — if using a personal Play Console account, complete 12+ opted-in testers for 14 continuous days.
3. **Production Staged Rollout:**
   - **5%** for 24–48 hours — monitor Android Vitals (crash-free sessions > 99.5%, ANR rate < 0.2%), server `5xx` rate, and Sentry alerts.
   - **20%** for 48 hours — monitor peak morning booking bursts.
   - **50%** for 48 hours.
   - **100%** general availability.
4. **Force-update emergency switch:** If a critical security or schema incompatibility ships, bump `MIN_ANDROID_VERSION_CODE` on the backend so older clients show the blocking Google Play update modal.
