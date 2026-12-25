# Android course release record

This record separates source readiness from a tested, distributable APK. Fill the evidence fields only after observing each result on the named build.

## Source readiness

- Stack: Expo/React Native Android, NestJS API, PostgreSQL, Redis. Deployment target for `v1.6.0` is Railway (Backend API) + EAS signed Android APK (`mobile-web` excluded).
- Core vertical slice: student/admin login with refresh-token rotation, room search, permission-document upload, reservation, waitlist/check-in workflows, admin decision, password change, and cancellation. The room repository validates API responses and has success, empty, HTTP-error, invalid-model, and invalid-JSON tests.
- Advanced features: dynamic expiring QR check-in, local reminders, optional decision push, 6-language i18n (`id` default), and unified dark/light theming. Camera permission is requested from the scanner; decision push permission is requested from **Enable decision alerts**.
- CI, Railway API (`server/railway.json`), VPS deployment, and EAS APK workflows are configured. A successful JavaScript export is not an APK installation test.
- Release candidate `v1.6.0` notes are documented in [release-notes-v1.6.0.md](./release-notes-v1.6.0.md). Re-run the full local and CI gate on the selected candidate commit before deploying Railway and building the APK.
- Do not use `npm audit fix --force` for the release candidate; verify `npm audit --omit=dev` results on both `server` and `mobile` before marking the release GO.

## Candidate build (`v1.6.2`)

Deploy the `server` service to Railway first (`preDeployCommand` runs `prisma migrate deploy` including `20261217000100_room_workflows` and `20261218000100_refresh_tokens`) and verify `GET /api/v1/health/ready` returns `200` before building the `v1.6.2` Android APK. Set the EAS `preview` variable `EXPO_PUBLIC_API_URL` to the live Railway HTTPS API URL.

| Field | Observed value |
| --- | --- |
| Release candidate version and source commit | `1.6.2` (`versionCode 14`, commit `fa09877` — native session-restore retry fix, document viewer 401 refresh & Android share fallback, Android keyboard padding fix, i18n polish, version footer, and seeded room preview photos) |
| CI run URL and result | [51820199152](https://github.com/celineemercy/space-sync/actions/runs/51820199152) — `success` (`secret-scan`, `server`, `mobile`) |
| Public Railway HTTPS API base URL and `/health/ready` result | `https://space-sync-production.up.railway.app/api/v1` — `HTTP 200` (`database: reachable`, `redis: reachable`), redeploy `61d1f1d9-4c8e-4669-b395-40748608b049` |
| `v1.6.2` EAS APK build ID and URL | `545f73a5-2a38-479d-b38d-01033dad0d30` ([EAS Logs](https://expo.dev/accounts/celineemercy/projects/space-sync/builds/545f73a5-2a38-479d-b38d-01033dad0d30)) |
| APK SHA-256 and signing verification | `E57E26FD600D49175916C375F5200716268A571C904B34E393C7246E81DC3706` (signed via EAS keystore `un6XUgG0Fm`) |
| Device model, Android version, test date | Pending physical-device UAT |

Use `docs/ci-cd.md` and `docs/testing-guide.md` for deployment and build commands. Set the EAS preview API URL to the deployed HTTPS endpoint, run the existing push configuration check, then build from the selected clean commit. Keep the downloaded APK and credentials outside Git. Record a new candidate number whenever code changes after testing.

## Native acceptance matrix

Record pass/fail, device, and an issue link for each case:

1. Install and cold start with Metro stopped; check icon, splash, displayed version, and HTTPS connectivity.
2. Sign in, search with filters, open a room, upload a PDF or image, create a reservation, review it as admin, receive the decision, and cancel where allowed.
3. Deny camera permission, use search instead, then grant camera permission and scan a room QR code.
4. Sign in with notifications denied: no permission prompt and booking still works. Enable decision alerts, grant permission, test approved and rejected notifications in foreground, background, and cold start; tap each to open the correct reservation.
5. Sign out and switch accounts. A notification or cached reservation for the first account must not reveal its details to the second account.
6. Test offline reads and online-only mutations. Test 360 × 800 and a wide Android layout, keyboard open, 200% text, and TalkBack labels and focus order.

## Tester and handoff record

Two testers outside the development team should independently install the same candidate and complete a room reservation. Record each device, Android version, duration, outcome (independent/assisted/failed), confusing step, and issue link. Mark **GO** only when both install and finish independently with no critical defect. Otherwise log the defect, fix it, make the next candidate, and repeat the failed scenario and regression checks.

Attach release notes with installation steps, changes, test focus, and known issues; a short demo video; the bug log; CI and build links; the security before/after evidence from `docs/security-review.md`; and a brief retrospective. Do not include passwords, JWTs, push tokens, signing material, or private documents.
