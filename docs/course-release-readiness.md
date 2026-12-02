# Android course release record

This record separates source readiness from a tested, distributable APK. Fill the evidence fields only after observing each result on the named build.

## Source readiness

- Stack: Expo/React Native Android, NestJS API, PostgreSQL. Separate Flutter and GitHub Pages exercises are not part of this app.
- Core vertical slice: login, search, permission-document upload, reservation, admin decision, and cancellation. The room repository validates API responses and has success, empty, HTTP-error, invalid-model, and invalid-JSON tests.
- Advanced features: QR scanner, local reminders, and optional decision push. Camera permission is requested from the scanner; decision push permission is requested from **Enable decision alerts**.
- CI, VPS deployment, and EAS APK workflows are configured. A successful JavaScript export is not an APK installation test.
- Local validation on 26 November 2026: mobile typecheck, lint, 118 tests, Android bundle export, and all 21 Expo Doctor checks passed. Server typecheck, lint, 51 tests, and build also passed. Re-run the full gate on the selected candidate commit.
- The mobile production dependency audit dropped from 19 findings to 6 after SDK 57 patch alignment and safe fixes. The remaining 3 moderate and 3 high findings are in Expo/Expo Router transitive dependencies; npm's suggested automatic fixes cross to Expo SDK 58 or downgrade Expo. Do not use `npm audit fix --force` for the course candidate. Triage these findings before marking the release GO.

## Candidate build

As checked on 26 November 2026, Expo has two completed internal APK builds from commit `57cebd9` (12–13 November), before the current notification work. GitHub Actions has no `build-apk.yml` run; the `android-preview` environment has no `EXPO_TOKEN` secret; and `vps-production` has no `VPS_API_DOMAIN` variable. The EAS preview API URL is still `https://YOUR-API-DOMAIN/api/v1`. Configure these owner-controlled resources and verify the HTTPS API before building the **current** candidate.

| Field | Observed value |
| --- | --- |
| Release candidate version and source commit | Pending |
| CI run URL and result | Pending for candidate commit |
| Public HTTPS API base URL and health result | Pending |
| EAS APK build ID and URL | Pending |
| APK SHA-256 and signing verification | Pending |
| Device model, Android version, test date | Pending |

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
