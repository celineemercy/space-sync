# Implementation Plan — Device Permission Risk (Decision Push Notifications)

## 1. Risk Summary

- **Category**: Device permission (*Izin perangkat* — push notification permission)
- **Feature**: Student reservation decision push alerts (`AuthProvider`, `registerDecisionPush`, `DecisionPushControl`)
- **Trigger (Before)**: On native builds (baseline commit `41eb528`), signing in as a student automatically triggered `registerDecisionPush()`, which called `Notifications.requestPermissionsAsync()` and registered the device's Expo Push Token with `POST /auth/push-token` even though the user had not opted in to decision alerts.
- **Exposed Access & Data**:
  - Unprompted request for device notification permission (`POST_NOTIFICATIONS` on Android / iOS notification authorization) during an unrelated login flow.
  - Automatic collection and server-side association of the device's Expo Push Token (`getExpoPushTokenAsync`) with the student account without explicit consent.

## 2. Goals & Acceptance Criteria

1. **No permission prompt on sign-in**: Signing in or registering as a student must never call `Notifications.requestPermissionsAsync()` or register a push token unless the user has previously opted in.
2. **Explicit, contextual opt-in**: Notification permission is requested only when the student explicitly taps **Enable decision alerts** in *My Reservations*.
3. **Graceful degradation on denial**: Denying notification permission shows a clear status message without blocking core room search, booking, or reservation viewing flows.
4. **Per-user opt-in persistence**: Opt-in preference is stored per `userId` so returning opted-in users silently re-register on app restart without re-prompting, while other accounts on the same device remain opted out by default.
5. **Clean opt-out & sign-out**: Turning alerts off or signing out deregisters the push token on the server (`DELETE /auth/push-token`) and prevents stale/in-flight registration callbacks from re-attaching a token after sign-out or account switch.

## 3. Implementation Steps

### Phase 1 — Gate Permission Request in Push Registration Service
- **File**: `mobile/src/features/notifications/decision-push.ts`
- Add an explicit `requestPermission = false` parameter to `registerDecisionPush(accessToken, isCurrent, requestPermission)`.
- Always check current permission via `Notifications.getPermissionsAsync()` first.
- Only call `Notifications.requestPermissionsAsync()` when `requestPermission === true` and permission is not already granted/provisional.
- Abort and return `null` if permission is not granted or if `isCurrent()` returns `false` (guarding against session changes mid-flight).
- Ensure `removeDecisionPush(accessToken, token)` uses a bounded timeout (`AbortController`, 4s) and bypasses the global 401 handler during sign-out.

### Phase 2 — Persist Per-User Opt-In Preference
- **Files**:
  - `mobile/src/features/notifications/decision-push-preference.ts`
  - `mobile/src/features/notifications/decision-push-preference.web.ts`
- Store the opt-in flag in `expo-secure-store` keyed per user (`space-sync.decision-push.${userId}`) on native builds (no-op on web).
- Provide `decisionPushOptedIn(userId)` and `setDecisionPushOptIn(userId, enabled)` so switching accounts on a shared device never leaks opt-in state across users.

### Phase 3 — Refactor Auth Lifecycle & Add Explicit Enable/Disable Actions
- **File**: `mobile/src/providers/auth-provider.tsx`
- Track `decisionPushEnabled` state plus `sessionGeneration` and `pushPreferenceRead` refs to eliminate race conditions during rapid sign-in/sign-out or account switches.
- On student session restore/sign-in:
  - Read `decisionPushOptedIn(user.id)` without prompting.
  - Only run silent registration (`registerDecisionPush(accessToken, isCurrent, false)`) and attach `watchDecisionPushTokens` when `decisionPushEnabled === true`.
- Expose `enableDecisionPush()` and `disableDecisionPush()` in `AuthContext`:
  - `enableDecisionPush()` calls `registerDecisionPush(..., true)`, persists `setDecisionPushOptIn(user.id, true)`, and rolls back server registration if the session changes or preference storage fails.
  - `disableDecisionPush()` calls `removeDecisionPush(...)` **before** clearing local opt-in state and updating UI to off.
- On `signOut()`:
  - Increment `sessionGeneration` and `pushPreferenceRead`, reset `decisionPushEnabled` to `false`, and invoke `removeDecisionPush` in the cleanup batch (logging failures safely via `logRuntime` without tokens/PII).

### Phase 4 — Contextual Opt-In UI Control
- **File**: `mobile/src/features/notifications/decision-push-control.tsx`
- Render a dedicated **Reservation decision notifications** card in the student *My Reservations* screen (hidden on web).
- Explain the purpose clearly ("Optional alerts when an admin approves or rejects your request.") before requesting permission.
- Toggle between **Enable decision alerts** and **Turn off decision alerts**, showing loading state and accessible error feedback via `StatusMessage` when permission is denied or network registration fails.

### Phase 5 — Automated Tests & Verification
- **Unit & integration tests**:
  - `mobile/src/features/notifications/decision-push.test.ts`: Verify `registerDecisionPush` does not prompt when `requestPermission` is `false`, prompts when `true`, skips server registration when denied or stale, and cleans up via `removeDecisionPush`.
  - `mobile/src/features/notifications/decision-push-preference.test.ts`: Verify per-user key isolation and delete on opt-out.
  - `mobile/src/providers/auth-provider.test.tsx`: Verify student sign-in does not prompt, explicit `enableDecisionPush` prompts and persists, `disableDecisionPush` deregisters before updating UI, and `signOut` removes registration and cancels stale in-flight registrations.
- **Native before/after verification** (for release evidence in `docs/security-review.md`):
  1. **Before (`41eb528`)**: Install native build, clear notification permission, sign in as student -> confirm OS notification prompt appears immediately on sign-in.
  2. **After (revised candidate)**:
     - Clear notification permission and sign in as student -> confirm **no** permission prompt appears.
     - Open *My Reservations*, tap **Enable decision alerts** -> confirm OS prompt appears.
     - Deny permission -> confirm friendly error message and that room search/booking still succeeds.
     - Grant permission on a later attempt -> confirm decision push delivery; then sign out and confirm token deregistration.

## 4. Quality Gates

Run before merging or building the release candidate:
- `mobile`: TypeScript typecheck, ESLint, Jest test suite (`auth-provider.test.tsx`, `decision-push.test.ts`, `decision-push-preference.test.ts`, and full suite).
- `server`: TypeScript typecheck, ESLint, and push-token endpoint tests.
- Confirm no sensitive tokens, credentials, or PII are emitted in runtime logs (`mobile/src/lib/runtime-log.ts`).
