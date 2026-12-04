# Security Review Notes

Review date: 13 November 2026

## Implemented controls

- Argon2id password hashing and time-limited JWT authentication.
- Startup validation for database URL, JWT secret length, port, environment, expiry, timezone, and optional CORS origins.
- DTO validation rejects unknown input fields.
- API errors avoid stack traces and credentials in client responses.
- Explicit 32 KB JSON body limit.
- Configurable CORS allow-list for browser clients.
- Global API rate limiting with a stricter login limit.
- Proxy-aware client IP handling and standard Helmet HTTP headers.
- Ownership checks for reservation cancellation.
- Server-side admin role checks, protected permission-file access, file signature and size validation, and timed file deletion.
- PostgreSQL row locking and a transactional conflict recheck before reservation creation.
- Secrets, signing files, local environment files, and APK/AAB artifacts are ignored by Git.
- Web sessions use server-backed PostgreSQL `WebSession` records (SHA-256 token hashes only), host-only `HttpOnly` persistent cookies (`SameSite=Lax`, `Path=/`, `Secure` on production HTTPS, absolute 3600s expiry), explicit `CORS_ORIGIN` allow-list with `credentials: true`, trusted `Origin` validation, session-bound `X-CSRF-Token` checks on all cookie mutations (including logout and multipart uploads), fail-closed logout with retry across reload, and one-time legacy `localStorage` cleanup. Native mobile builds continue using `Bearer` JWTs stored in `expo-secure-store`.
- The VPS Compose stack exposes only Caddy; PostgreSQL and the API remain on a private Docker network.
- Production containers use health checks, bounded JSON logs, least-privilege API capabilities, and a non-root API user.

## Dependency audit disposition

`npm audit fix` was run without `--force` on the server. `npm audit --omit=dev` reported zero server production dependency vulnerabilities at the earlier review. On 26 November 2026, the mobile production audit reported six remaining transitive Expo/Expo Router findings (three moderate, three high) after SDK 57 patch alignment and safe `zod`/`shell-quote` fixes. The critical `shell-quote` finding is resolved. Review the remaining findings before APK distribution; npm's suggested forced fixes change the Expo major version or downgrade it.

Recheck advisories before public deployment. Do not use `npm audit fix --force` without a deliberate framework migration and full regression test.

## Release requirements

- Replace every local/demo secret in the deployment secret manager.
- Set `CORS_ORIGIN` to the exact allowed web origins if a browser client is deployed.
- Terminate public traffic with HTTPS.
- Restrict database network access to the application/deployment environment.
- Add infrastructure-level login rate limiting before public exposure.
- Retain database backups and rotate any credential suspected of disclosure.

## Course privacy exercise: decision alert permission

The previous native student sign-in effect called `registerDecisionPush`, which requested notification permission even though the student had not chosen decision alerts. This exposed a device permission prompt during an unrelated action. The revised flow shows **Enable decision alerts** in My Reservations; only that action may request permission. A saved, per-user choice lets an existing opt-in register again after restart without prompting. Turning alerts off removes the server registration before the UI reports them off. Camera permission remains tied to opening the QR scanner. No location or motion-sensor permission is requested.

Reproduce the before case from commit `41eb528`: install a native build, clear its notification permission, sign in as a student, and observe the prompt. For the revised candidate, repeat sign-in and verify no prompt; tap **Enable decision alerts** and verify the prompt appears, then deny it and confirm booking still works. Grant it on a later attempt, sign out, and confirm the registration is removed. The automated guard is `mobile/src/providers/auth-provider.test.tsx` plus `mobile/src/features/notifications/decision-push.test.ts`. Native before/after screenshots and delivery results remain to be recorded during APK acceptance.
