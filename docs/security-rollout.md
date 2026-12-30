# Security and Performance Hardening Rollout (v1.2.0)

This release closes confirmed booking and upload abuse paths, adds shared Redis-backed rate and concurrency limits, bounds API queries and offline caches, encrypts personal offline data on Android, removes browser persistence of personal reservations on web, and upgrades the mobile app to Expo SDK 58 (`1.2.0`).

Existing `v1.1.1` API response shapes (`GET /rooms`, `GET /rooms/availability`, `GET /reservations/mine`) remain backward-compatible during the rollout; new reservation fields (`pendingExpiresAt`, `policyReviewRequired`) are additive.

## 1. Pre-deployment staging validation

1. Confirm all CI gates pass on `dev`:
   - Secret scanning (`gitleaks`)
   - Server & mobile zero-advisory production dependency audits (`npm audit --omit=dev`)
   - Schema & migration validation (`npx prisma validate`, `prisma migrate deploy`, `prisma migrate status`)
   - Security regression suites (`server/src/security-hardening.spec.ts`, `mobile/src/storage/database.security.test.ts`, `mobile/src/storage/database.web.security.test.ts`)
   - Android and web Expo exports (`expo export --platform android`, `expo export --platform web`)
2. Run a load test against the seeded staging environment and compare with the recorded baseline:
   ```bash
   # Record baseline before rollout
   SPACE_SYNC_API_URL=https://<staging>/api/v1 OUTPUT_BASELINE_JSON=baseline.json npm run test:load
   # Compare post-update staging against baseline (blocks on any 5xx or material p95 regression)
   SPACE_SYNC_API_URL=https://<staging>/api/v1 BASELINE_JSON=baseline.json npm run test:load
   ```

## 2. Railway API deployment order

For full Railway service setup, volume mounting, `RAILWAY_RUN_UID=0`, and the complete environment variable table, see [railway-deployment.md](./railway-deployment.md).

1. Add a private Redis service to the existing Railway project and reference its URL in the API service as `REDIS_URL=${{Redis.REDIS_URL}}`. Keep Redis private (no public TCP proxy).
2. Confirm the API service has:
   - Persistent `DOCUMENT_STORAGE_DIR` outside any public web root
   - Existing `DATABASE_URL`, `JWT_SECRET`, `CORS_ORIGIN`, and `NODE_ENV=production`
   - Do **not** deploy the API before `REDIS_URL` is configured: production startup intentionally fails closed without shared rate limiting.
3. Deploy the backward-compatible API. Railway runs `./node_modules/.bin/prisma migrate deploy` via `preDeployCommand` (configured in `server/railway.json`) before launching Node:
   - Existing `PENDING` reservations receive a 24-hour rollout grace period (`pendingExpiresAt = NOW() + 24 hours`).
   - Existing `PENDING` reservations exceeding the 30-day horizon, 8-hour duration, or 3-pending-per-student limit are flagged `policyReviewRequired = true` for admin review and expire automatically if undecided when the grace period ends.
   - Keep the previous Railway deployment available for rollback. The migration is additive and does not need reversal if the app is rolled back.
4. Verify Railway deployment before shipping the APK:
   - `GET /api/v1/health` (or `/api/v1/health/ready`) returns `200 { status: "ok", database: "reachable", redis: "reachable" }`.
   - Test student login, room listing, availability search, 7-day room schedule, booking upload (confirming `Content-Disposition: attachment` on document download), cancellation, and admin pending queue review.
   - Verify Railway logs show no migration or Redis connection errors.

## 3. Signed Android v1.2.0 APK build and physical-device verification

1. Build the signed **v1.2.0** release APK (Expo SDK 58, `allowBackup: false`, encrypted Android SQLite personal cache).
2. Install the signed `v1.2.0` APK **over an existing `v1.1.1` installation** on a physical Android phone and verify:
   - Existing `v1.1.1` plaintext reservation cache is wiped on first launch and replaced with AES-256-GCM encrypted rows backed by a device-protected `SecureStore` key.
   - Full student flow: sign in, search (<= 30 days, <= 8 hours), 7-day room calendar, permission document upload, offline reservation viewing, cancellation, and sign-out (cache + encryption key cleared).
   - Full admin flow: pending queue review, policy-exception indicator, document download, approval/rejection, and push decision flow.
3. Publish the signed `v1.2.0` APK only after physical-device testing passes.

## 4. Post-deployment monitoring

Monitor Railway API logs and metrics after rollout:
- **429 responses:** `rate_limit_rejected`, `upload_concurrency_rejected`, `upload_hourly_limit_exceeded`
- **Limiter outages (503):** `rate_limiter_unavailable`, `upload_limiter_unavailable`
- **Upload failures:** `booking_upload_rejected`
- **Pending expiry & document/staging cleanup:** `reservation_maintenance_completed` (`expiredPending`, `removedDocuments`, `removedStaging`, `rssMb`)
- **API latency & errors:** `HttpRequest` (`route`, `status`, `durationMs`) — alert on any 5xx spike or sustained memory (`rssMb`) growth.

## Student registration and session rollout

- Apply the Prisma migration and deploy the API while authentication endpoints are in maintenance. Replace all API replicas before restoring traffic so every replica enforces the session version and verification flow. Existing accounts can keep signing in. Existing access tokens without a version can expire naturally unless the account has already moved to a newer version.
- Deploy the updated web app and make the updated APK available. Older clients can sign in, and their first-time registration requests receive `EMAIL_VERIFICATION_REQUIRED` with an app update message. The updated client uses `/api/v1/rooms/booking-context` for its campus date and time.
- To enable student signup, set `ALLOWED_EMAIL_DOMAINS` to the approved campus domains, configure `REGISTRATION_SMTP_URL` and `REGISTRATION_EMAIL_FROM`, and use a dedicated random `REGISTRATION_CODE_SECRET` with at least 32 characters. Use `smtps://` for implicit TLS or `smtp://` for required STARTTLS. Keep these values in the environment secret store. Verify delivery with an approved staging mailbox before enabling production signup.
- Track registrations completed against codes sent, SMTP delivery failures, `401` responses from `/auth/refresh`, and failures loading `/rooms/booking-context`. A rollback must preserve OTP enforcement and session-version checks. If email delivery is unavailable, remove the SMTP registration configuration to keep signup closed while account login remains available.

## Ringkasan log reservasi

Ekspor log layanan API dari Railway atau Docker Compose. Simpan setiap baris log dengan timestamp aslinya. Jalankan perintah berikut dari folder `server`.

```sh
node scripts/summarize-booking-logs.mjs api.log --since 2026-12-28T00:00:00+07:00 --until 2026-12-29T00:00:00+07:00
```

Gunakan `-` untuk membaca dari stdin. Rentang mencakup waktu mulai hingga sebelum waktu akhir. Ringkasan menghitung percobaan SMTP yang diterima penyedia dan yang gagal, hasil refresh Android di server, serta hasil pengajuan web dan Android. Baris HTTP `202` dari permintaan OTP tidak dihitung sebagai pengiriman. Konflik slot, validasi, batas permintaan, dan gangguan layanan dihitung terpisah. Cek `relevantRecordsWithoutTimestamp` jika total lebih kecil dari perkiraan pada rentang yang dipilih.
