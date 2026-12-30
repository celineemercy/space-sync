# space-sync Implemented Architecture

## Document Status

This document describes the **currently implemented architecture** of `space-sync` (as of `v1.6.x`, mobile `1.6.1`). It mirrors the structure of [architecture-plan.md](./architecture-plan.md) so the initial 12-meeting MVP plan and the actual implemented system can be compared side by side.

## Plan vs. Implemented Summary

| Area | Planned (`architecture-plan.md`) | Implemented (Current Codebase) |
| --- | --- | --- |
| **Scope & Roles** | Student-only MVP with seeded accounts; no admin UI, QR check-in, push notifications, or room management | Full Student + Admin app with student self-registration, one-time admin setup, approval workflow with permission documents, QR check-in/early check-out, no-show release, waitlist, room blocks, change requests, facility issues, inbox, and push alerts |
| **Data & Infra Stores** | PostgreSQL + mobile SQLite + SecureStore | PostgreSQL + **Redis** (versioned response cache, rate limiting, upload limiting, JWT revocation) + **Private File Storage** (`DOCUMENT_STORAGE_DIR` for PDF/image uploads & room gallery) + **Expo Push Service** + encrypted mobile SQLite + SecureStore |
| **Backend Modules** | 6 modules (`Auth`, `Rooms`, `Availability`, `Reservations`, `Prisma`, `Common`) | Modular monolith expanded to **11 NestJS modules** (`Auth`, `AdminUsers`, `Rooms`, `Availability`, `ClassSchedules`, `Reservations`, `Notifications`, `Redis`, `Prisma`, `Health`, `App`) + shared `Common` & `Config` |
| **API Endpoints (`/api/v1`)** | 7 core endpoints | **60+ endpoints** covering auth/refresh/web sessions, rooms & image gallery, availability/alternatives, reservations & approval, QR check-in/out, change requests, facility issues, inbox, waitlist, room blocks, class schedule CRUD/CSV import, admin users & stats, and health probes |
| **Database Schema** | 6 entities (`User`, `Room`, `Facility`, `RoomFacility`, `ClassSchedule`, `Reservation`); 2 reservation statuses (`CONFIRMED`, `CANCELLED`) | **14 entities** and **5 enums**; adds `WebSession`, `RefreshToken`, `RoomImage`, `ReservationChangeRequest`, `FacilityIssue`, `FacilityIssueUpdate`, `RoomBlock`, `WaitlistEntry`, `InboxNotification`; 6 reservation statuses (`PENDING`, `CONFIRMED`, `REJECTED`, `EXPIRED`, `CANCELLED`, `NO_SHOW`) |
| **Booking Lifecycle** | Direct `CONFIRMED` booking on submit; cancel only | Approval workflow: starts `PENDING` (requires PDF/JPG/PNG permission document) → admin `CONFIRMED`/`REJECTED` or auto-`EXPIRED` (24h) → QR check-in / early check-out or auto-`NO_SHOW`; supports change requests & waitlist offers |
| **Auth & Security** | Single time-limited JWT in SecureStore; no refresh tokens; no self-registration | Short-lived JWT (`15m`) + rotating `RefreshToken` (`14d`) with family revocation, Redis token revocation, HttpOnly cookie `WebSession` + CSRF for web, Argon2id, Helmet, fail-closed Redis rate/upload limiting, AES-256-GCM encrypted Android SQLite cache, cleartext disabled |
| **Mobile Screens & UX** | 6 core screens (Login, Search, Results, Details, Confirm, My Reservations) | **20+ Expo Router screens** (Auth group, 4 main tabs including Saved Rooms & Profile, Room/Reservation details, QR Scanner, Inbox, Waitlist, Change Request, Facility Issues, and 7 Admin screens) + 6-language i18n + Dark/Light themes |
| **Testing & CI/CD** | Unit, integration, and acceptance tests planned alongside features | Vitest (unit, integration, e2e, security hardening, smoke, load tests) on server; Jest + RNTL (unit, component, cache/storage security tests) on mobile; GitHub Actions CI (`gitleaks`, `npm audit`, lint/typecheck/test/export), VPS deploy, and EAS Android APK builds |
| **Deployment** | Local Docker + Android demo | Local Docker Compose, Railway production deployment (backend-first with Prisma `preDeployCommand`, private Postgres & Redis, persistent volume), VPS Docker Compose + Caddy, and signed EAS Android APKs |

---

## 1. Goals and Constraints

### Architecture Goals Retained from Plan

- Keep mobile and backend codebases cleanly separated as two independent TypeScript projects (`mobile/` and `server/`) without a shared workspace package.
- Keep PostgreSQL and the NestJS backend as the authoritative source of truth for authentication, availability, conflict checks, and workflow decisions.
- Prevent double bookings under concurrency using database transactions and locking.
- Provide resilient offline read access on Android via SQLite while requiring a live network connection for all state-changing operations.
- Store all timestamps in UTC and display them in campus time (`CAMPUS_TIMEZONE`, default `Asia/Jakarta`).
- Maintain a **modular monolith** architecture rather than splitting into microservices.

### Planned Non-Goals That Were Implemented

Several capabilities explicitly deferred in [architecture-plan.md](./architecture-plan.md) were implemented in subsequent iterations (`v1.1`–`v1.6`):

- **QR-based check-in & automatic no-show release** (dynamic expiring QR codes generated on the server, in-app scanner, early check-out, and scheduled no-show maintenance).
- **Push notifications & in-app inbox** (optional Expo Push decision alerts, local 30-minute reminders, and persistent `InboxNotification` feed).
- **In-app administration** (reservation approval/rejection with document review, room CRUD & image gallery, room status & temporary blocks, class schedule CRUD & CSV import, user/role management, facility issue triage, and admin stats).
- **Student self-registration & refresh-token rotation** (plus one-time `ADMIN_SETUP_TOKEN` bootstrap and web cookie sessions).
- **Booking workflows** (same-day room/time alternatives, waitlist with timed offers, reservation change requests, and private facility issue reporting).

### Remaining Non-Goals / Boundaries

- No offline creation or offline mutation queue for reservations.
- No live integration with external campus academic or SSO/identity systems.
- No payment/commercial billing features.
- No public App Store / native iOS release (Android is the primary target, with Expo Web for development preview).

---

## 2. Architecture Overview

`space-sync` runs a client-server architecture backed by a NestJS modular monolith, PostgreSQL, Redis, and private disk storage for uploaded documents and room images.

### System Context

```mermaid
flowchart LR
    Student[Student]
    Admin[Campus Admin]
    App[space-sync Mobile / Web App]
    API[space-sync NestJS API /api/v1]
    DB[(PostgreSQL)]
    Redis[(Redis)]
    Files[(Private Storage Volume)]
    ExpoPush[Expo Push Service]

    Student -->|Search, book, check-in, issues, waitlist| App
    Admin -->|Approve, manage rooms/schedules/blocks/users| App
    App -->|HTTPS + JWT Bearer or Web Cookie| API
    API -->|Prisma ORM| DB
    API -->|Cache, Rate Limit, Revocation| Redis
    API -->|Documents, Room Images, Issue Photos| Files
    API -.->|Optional Decision Alerts| ExpoPush
```

### Container Architecture

```mermaid
flowchart LR
    subgraph Mobile[Expo App - Android & Web Preview]
        UI[Expo Router Screens & UI]
        Providers[Theme / i18n / Toast / Auth Providers]
        Features[Feature Modules & Use-Cases]
        Query[TanStack Query Server-State]
        Local[(Encrypted SQLite Cache - Android)]
        Secure[Expo SecureStore - Tokens & Cache Key]

        UI --> Providers
        UI --> Features
        Features --> Query
        Query <--> Local
        Features <--> Secure
    end

    subgraph Server[NestJS Modular Monolith]
        Middleware[Request ID, Helmet, CORS, Throttler]
        Controllers[REST Controllers & ValidationPipe]
        Guards[JWT / Admin / Upload Limit Guards]
        Services[Domain Services & Maintenance Jobs]
        Prisma[Prisma Client + pg Adapter]
        RedisClient[RedisService & CacheService]
        Storage[PrivateUpload / Documents / RoomImages]

        Middleware --> Controllers
        Controllers --> Guards
        Guards --> Services
        Services --> Prisma
        Services --> RedisClient
        Services --> Storage
    end

    Query <-->|HTTPS / JSON & Multipart| Middleware
    Prisma <--> Database[(PostgreSQL)]
    RedisClient <--> Redis[(Redis)]
    Storage <--> Disk[(DOCUMENT_STORAGE_DIR)]
```

---

## 3. Implemented Repository Structure

```text
space-sync/
├── mobile/
│   ├── src/
│   │   ├── app/                      # Expo Router file-based screens
│   │   │   ├── (auth)/               # login, register, admin-setup
│   │   │   └── (app)/                # (tabs)/[search, saved, reservations, profile]
│   │   │                             # room/[id], reservation/[id], scan, inbox, waitlist,
│   │   │                             # change-reservation, facility-issues,
│   │   │                             # admin, admin-request/[id], admin-room, admin-schedule,
│   │   │                             # admin-users, admin-changes, admin-room-blocks, admin-check-in-qr
│   │   ├── components/               # Shared UI, auth gate, date-time controls, error boundary
│   │   ├── constants/                # Dark/Light theme tokens
│   │   ├── features/                 # admin, auth, booking-tools, notifications, reminders,
│   │   │                             # reservations, room-workflows, rooms, saved-rooms
│   │   ├── i18n/                     # 6-language translations (id, en, ja, zh, ko, th)
│   │   ├── lib/                      # API client (auto-refresh, upload fallback), date-time, runtime-log
│   │   ├── providers/                # AppProviders, Auth, Language, Theme, Toast
│   │   ├── storage/                  # SQLite + AES-256-GCM cache-crypto, SecureStore session, web variants
│   │   └── types/                    # Domain & API TypeScript types
│   └── package.json
├── server/
│   ├── prisma/
│   │   ├── schema.prisma             # 14 models, 5 enums
│   │   ├── migrations/               # 15 additive SQL migrations
│   │   └── seed.ts                   # Demo rooms, facilities, schedules, accounts
│   ├── src/
│   │   ├── admin-users/              # Admin user listing, creation, role & password management
│   │   ├── auth/                     # Login, register, admin-setup, JWT/refresh, web sessions, push tokens
│   │   ├── availability/             # Schedule/block-aware availability & same-day alternatives
│   │   ├── class-schedules/          # Class schedule CRUD & CSV import
│   │   ├── common/                   # Guards, throttler storage, booking policy, advisory locks,
│   │   │                             # check-in tokens, private upload, exception filter
│   │   ├── config/                   # Zod/env validation & proxy/CORS parsing
│   │   ├── health/                   # /health, /health/live, /health/ready
│   │   ├── notifications/            # Expo Push dispatch & push-token validation
│   │   ├── prisma/                   # PrismaService with @prisma/adapter-pg
│   │   ├── redis/                    # Dual-stack ioredis & versioned CacheService
│   │   ├── reservations/             # Booking, approval, documents, QR check-in/out, changes,
│   │   │                             # facility issues, waitlist, room blocks, inbox, admin stats
│   │   └── rooms/                    # Room CRUD, gallery (sharp), schedule, check-in QR generation
│   └── package.json
├── deploy/                           # VPS Docker Compose, Caddyfile, backup/restore/deploy scripts
├── .github/workflows/                # ci.yml, build-apk.yml, deploy-vps.yml
├── docs/                             # Architecture plan & implemented, guides, ADRs, release notes
├── docker-compose.yml                # Local Postgres, Redis, API, and web preview
└── Architecture.md                   # High-level root architecture summary
```

---

## 4. Mobile Architecture

### Implemented Mobile Libraries

| Concern | Planned Choice | Implemented Choice |
| --- | --- | --- |
| Runtime | React Native + Expo | React Native `0.88.2`, React `19.3.0`, Expo SDK `58` |
| Navigation | Expo Router | `expo-router` (`~58.1.0`) under `mobile/src/app/` |
| Server state | TanStack Query | `@tanstack/react-query` (`^5.103.1`, `staleTime: 30s`, smart 4xx no-retry) |
| Global UI & Auth state | React Context (Auth only) | Context providers: `ThemeProvider`, `LanguageProvider`, `ToastProvider`, `AuthProvider` |
| Local cache | `expo-sqlite` | `expo-sqlite` (`~58.0.19`) + `@noble/ciphers` (`AES-256-GCM`) on Android; no personal reservation persistence on Web |
| Token storage | `expo-secure-store` | `expo-secure-store` (access + refresh tokens + cache encryption key on Android); HttpOnly cookies on Web |
| Forms & validation | React Hook Form + Zod | `react-hook-form` + `@hookform/resolvers` + `zod` |
| Device capabilities | None in MVP | `expo-camera` (QR scan), `expo-document-picker` (PDF/image), `expo-notifications` (reminders & Expo push), `expo-file-system`, `expo-sharing`, `expo-image`, `expo-crypto` |
| Localization & Theming | Not in MVP | 6 languages (`id` default, `en`, `ja`, `zh`, `ko`, `th`), unified Dark/Light palettes, global `ErrorBoundary` |

### Implemented Screen Flow

```mermaid
flowchart TD
    subgraph Auth["(auth)"]
        Login[Login - Student / Admin Toggle]
        Register[Student Register]
        AdminSetup[One-Time Admin Setup]
    end

    subgraph Tabs["(app)/(tabs)"]
        Search[Search & Filters]
        Saved[Saved Rooms & Notes]
        Bookings[My Reservations]
        Profile[Profile / Settings / Language / Theme]
    end

    subgraph StudentFlows["Student & Shared Screens"]
        RoomDetail[Room Detail, Gallery, 7-Day Calendar & Booking Form]
        ResDetail[Reservation Detail, Check-In/Out, Reminder, Cancel]
        Scan[QR Scanner - Room Lookup & Check-In]
        ChangeReq[Reservation Change Request]
        Issues[Facility Issue Reporting]
        Waitlist[Waitlist & Timed Offers]
        Inbox[In-App Inbox]
    end

    subgraph AdminFlows["Admin Screens"]
        AdminDash[Admin Queue & Stats]
        AdminReq[Review Request & Permission Document]
        AdminRoom[Room & Gallery Management]
        AdminSched[Class Schedule & CSV Import]
        AdminBlocks[Temporary Room Blocks]
        AdminChanges[Change Request Review]
        AdminUsers[User & Role Management]
        AdminQR[Dynamic Check-In QR Display]
    end

    Login --> Search
    Register --> Search
    AdminSetup --> AdminDash
    Search --> RoomDetail
    Search --> Scan 
    Scan --> RoomDetail
    Scan --> ResDetail
    Saved --> RoomDetail
    RoomDetail --> Bookings
    Bookings --> ResDetail
    ResDetail --> ChangeReq
    Profile --> Inbox
    Profile --> Waitlist
    Profile --> Issues
    Profile --> AdminDash
    AdminDash --> AdminReq
    AdminDash --> AdminRoom
    AdminDash --> AdminSched
    AdminDash --> AdminBlocks
    AdminDash --> AdminChanges
    AdminDash --> AdminUsers
    AdminDash --> AdminQR
```

### Implemented Local Cache Policy

- **Android (`mobile/src/storage/database.ts`):**
  - Uses serialized SQLite transactions (`space-sync.db`) to cache rooms, facilities, room schedules, availability snapshots, saved rooms/notes, and user reservations.
  - Personal offline payloads (reservations and user-scoped availability) are encrypted with **AES-256-GCM** (`@noble/ciphers`, `cache-crypto.ts`) using a key stored in `expo-secure-store`.
  - Enforces bounded retention: reservations retained for 30 days, availability cache TTL 24 hours (capped at 20 entries per user), past room schedules pruned against campus today.
  - On sign-out, personal cache data and the encryption key are wiped.
- **Web (`mobile/src/storage/database.web.ts`):**
  - Intentionally avoids persisting personal reservation records in browser storage; relies on authenticated API calls via HttpOnly session cookies.
- **Mutations:** Still strictly online-only; successful mutations invalidate affected TanStack Query keys.

---

## 5. Backend Architecture

The backend remains a **NestJS (`^12.0.1`) modular monolith** using Prisma `7.10` with `@prisma/adapter-pg` and `ioredis`.

### Implemented Modules

| Module | Responsibility |
| --- | --- |
| `AppModule` | Root wiring, global `ConfigModule` (`validateEnvironment`), global `ThrottlerModule` + `AppThrottlerGuard` |
| `AuthModule` | Student/admin login (`expectedRole`), registration, one-time `admin-setup`, JWT + rotating `RefreshToken`, `TokenRevocationService` (Redis), `WebSessionService` (HttpOnly cookies + CSRF), password change, push-token registration |
| `RoomsModule` | Room listing/paging, details, facilities, room CRUD, status management, multi-image gallery (`sharp` sanitization/processing), daily/7-day schedules, dynamic check-in QR generation |
| `AvailabilityModule` | Schedule-, reservation-, status-, and block-aware availability search (standard & paged) plus same-day room/time alternatives (`08:00–20:00` campus hours) |
| `ReservationsModule` | Core reservation creation (with permission document upload), student/admin listing, approval/rejection, cancellation, QR check-in & early check-out, periodic maintenance (pending expiry, no-show release, staging/document cleanup), `ReservationChangeRequest`, `FacilityIssue`, `WaitlistEntry`, `RoomBlock`, `InboxNotification`, and `AdminController` stats |
| `ClassSchedulesModule` | Admin CRUD and bulk CSV import (`256kb` JSON limit) for class schedules |
| `AdminUsersModule` | Admin user listing, user creation, role updates, and password resets (protected by PostgreSQL advisory lock) |
| `NotificationsModule` | Optional Expo Push API delivery for reservation decisions and workflow alerts |
| `RedisModule` | Dual-stack (`family: 0`) `ioredis` connection management and namespace-versioned `CacheService` |
| `PrismaModule` | Shared `PrismaService` and PostgreSQL connection lifecycle |
| `HealthModule` | Liveness (`/health/live`) and readiness (`/health`, `/health/ready`) probes verifying PostgreSQL and Redis |
| `Common` & `Config` | `ApiException` / `ApiExceptionFilter`, `RedisThrottlerStorage`, `UploadLimiterService`, `booking-policy.ts`, `check-in-token.ts`, `private-upload.ts`, `advisory-locks.ts`, `campus-date.ts` |

### Implemented Request Processing Pipeline

```text
HTTP request
→ X-Request-Id assignment & structured JSON HttpRequest logging
→ Helmet security headers
→ Express JSON body limit (256kb for /class-schedules/import, 32kb default)
→ CORS allowlist (with credentials & X-CSRF-Token)
→ Global AppThrottlerGuard (Redis-backed: 120/min default, 2000/min IP burst; fail-closed in prod)
→ ValidationPipe (transform, whitelist, forbidNonWhitelisted → 400 VALIDATION_ERROR)
→ JwtAuthGuard (JWT Bearer or WebSession cookie + TokenRevocation check)
→ AdminGuard (role === ADMIN) / BookingUploadLimitGuard (Redis upload concurrency & hourly limits)
→ Controller → Application Service → Prisma Transaction / Redis Cache / Private Storage
→ ApiExceptionFilter (maps errors to standard ApiError JSON)
→ JSON / Binary Stream response
```

---

## 6. API Boundary (`/api/v1`)

All endpoints are prefixed with `/api/v1`. Authentication accepts either `Authorization: Bearer <jwt>` (mobile) or HttpOnly `WebSession` cookie + `X-CSRF-Token` (web).

### Health
| Method & Path | Responsibility | Auth |
| --- | --- | --- |
| `GET /health/live` | Process liveness check | No |
| `GET /health`, `GET /health/ready` | Readiness check verifying PostgreSQL and Redis reachability | No |

### Authentication, Sessions & Push Tokens
| Method & Path | Responsibility | Auth |
| --- | --- | --- |
| `POST /auth/login` | Email/password login (`expectedRole` check) → access JWT + refresh token | No |
| `POST /auth/register` | Student self-registration | No |
| `GET /auth/admin-setup/status` | Check if initial admin bootstrap is available | No |
| `POST /auth/admin-setup` | Create first admin using `ADMIN_SETUP_TOKEN` | No |
| `POST /auth/refresh` | Rotate refresh token and issue fresh access JWT | No (refresh token) |
| `POST /auth/logout` | Revoke access token & refresh token family | Yes |
| `PATCH /auth/password` | Change password and revoke prior sessions/tokens | Yes |
| `POST /auth/web/login`, `/web/register`, `/web/admin-setup` | Cookie-based web auth flows | No |
| `GET /auth/web/session`, `POST /auth/web/logout` | Inspect or terminate web session | Cookie / CSRF |
| `POST /auth/push-token`, `DELETE /auth/push-token` | Register or clear Expo push token | Yes |

### Rooms, Gallery & Availability
| Method & Path | Responsibility | Auth |
| --- | --- | --- |
| `GET /rooms`, `GET /rooms/paged`, `GET /rooms/facilities` | Browse rooms (with pagination) and facility catalog | Yes |
| `GET /rooms/availability`, `GET /rooms/availability/paged` | Schedule-, reservation-, and block-aware room availability | Yes |
| `GET /rooms/alternatives` | Same-day alternative rooms/slots (`08:00–20:00` campus time) | Yes |
| `GET /rooms/:roomId` | Room details, facilities, status, and gallery metadata | Yes |
| `GET /rooms/:roomId/schedule`, `GET /rooms/:roomId/schedule/week` | Single-day and 7-day campus room schedules | Yes |
| `GET /rooms/:roomId/preview`, `GET /rooms/:roomId/images/:imageId` | Serve room cover/gallery images | Yes / Signed |
| `POST /rooms`, `PATCH /rooms/:roomId` | Create/update room metadata, facilities, and status | Admin |
| `POST/DELETE /rooms/:roomId/preview`, `POST/PUT/PATCH/DELETE /rooms/:roomId/images/*` | Manage room gallery uploads, captions, cover, and sort order | Admin |
| `GET /rooms/:roomId/check-in-qr` | Generate expiring signed QR check-in payload & image | Admin |

### Reservations, Approvals & Check-In
| Method & Path | Responsibility | Auth |
| --- | --- | --- |
| `POST /reservations` | Submit `PENDING` reservation with multipart permission document | Yes + Upload Limit |
| `GET /reservations/mine`, `GET /reservations/mine/paged` | List authenticated user's reservations | Yes |
| `GET /reservations/:reservationId` | Get owned (or admin) reservation details | Yes |
| `GET /reservations/:reservationId/document` | Stream permission document (`Content-Disposition: attachment`) | Owner / Admin |
| `POST /reservations/check-in-by-room`, `POST /reservations/:reservationId/check-in` | Check in to a confirmed reservation (QR or room flow) | Yes |
| `POST /reservations/:reservationId/check-out` | Early check-out releasing the remaining slot | Yes |
| `PATCH /reservations/:reservationId/cancel` | Cancel an owned `PENDING` or `CONFIRMED` reservation | Yes |
| `GET /reservations/admin`, `GET /reservations/admin/:reservationId` | List and inspect reservations in admin queue | Admin |
| `PATCH /reservations/admin/:reservationId/approve`, `.../reject` | Approve (`CONFIRMED`) or reject (`REJECTED` + reason) | Admin |
| `GET /admin/stats` | Aggregate counts for admin dashboard | Admin |

### Workflows, Schedules & Admin Management
| Method & Path | Responsibility | Auth |
| --- | --- | --- |
| `GET /reservation-changes`, `GET /reservation-changes/page`, `POST /reservation-changes/reservation/:id`, `POST /reservation-changes/:id/withdraw`, `GET /reservation-changes/:id/document` | Student/admin reservation change requests with fresh permission document | Yes |
| `POST /reservation-changes/:id/approve`, `POST /reservation-changes/:id/reject` | Admin review of change requests | Admin |
| `GET /facility-issues`, `GET /facility-issues/page`, `POST /facility-issues`, `GET /facility-issues/:id`, `GET /facility-issues/:id/photo` | Report and track private facility issues with optional photo | Yes |
| `PATCH /facility-issues/:id` | Admin status update and note on facility issue | Admin |
| `GET /inbox`, `PATCH /inbox/read-all`, `PATCH /inbox/:id/read` | In-app notification inbox | Yes |
| `GET /waitlist`, `POST /rooms/:roomId/waitlist`, `DELETE /waitlist/:id` | Join, inspect, or leave room slot waitlist | Yes |
| `GET /rooms/:roomId/blocks`, `POST .../blocks/preview`, `POST/PATCH/DELETE .../blocks/*` | Manage temporary room blocks and preview impacted bookings | Admin |
| `GET/POST/PATCH/DELETE /class-schedules`, `POST /class-schedules/import` | Manage class schedules and bulk CSV import | Admin |
| `GET/POST /admin/users`, `PATCH /admin/users/:userId/role`, `PATCH /admin/users/:userId/password` | Admin user management | Admin |

### Error Contract

The standardized `ApiError` shape from the plan (`{ statusCode, code, message, details? }`) was implemented via `ApiException` and `ApiExceptionFilter`, expanded with `429 Too Many Requests` (rate/upload limiting) and `503 Service Unavailable` (fail-closed Redis limiter outage / readiness failure).

---

## 7. Data Architecture

Defined in [schema.prisma](../server/prisma/schema.prisma) across **14 models** and **5 enums** (15 additive migrations).

### Implemented Enums

- `UserRole`: `STUDENT`, `ADMIN`
- `RoomStatus`: `ACTIVE`, `MAINTENANCE`, `DISABLED`
- `ReservationStatus`: `PENDING`, `CONFIRMED`, `REJECTED`, `EXPIRED`, `CANCELLED`, `NO_SHOW`
- `ChangeRequestStatus`: `PENDING`, `APPROVED`, `REJECTED`, `WITHDRAWN`, `EXPIRED`
- `FacilityIssueStatus`: `NEW`, `IN_PROGRESS`, `RESOLVED`, `REJECTED`

### Implemented Entity Relationships

```mermaid
erDiagram
    USER ||--o{ RESERVATION : creates
    USER ||--o{ RESERVATION : decides
    USER ||--o{ WEB_SESSION : holds
    USER ||--o{ REFRESH_TOKEN : holds
    USER ||--o{ WAITLIST_ENTRY : joins
    USER ||--o{ INBOX_NOTIFICATION : receives
    USER ||--o{ ROOM_BLOCK : creates
    USER ||--o{ FACILITY_ISSUE : reports
    USER ||--o{ FACILITY_ISSUE_UPDATE : posts

    ROOM ||--o{ RESERVATION : receives
    ROOM ||--o{ CLASS_SCHEDULE : has
    ROOM ||--o{ ROOM_FACILITY : provides
    ROOM ||--o{ ROOM_IMAGE : displays
    ROOM ||--o{ ROOM_BLOCK : blocked_by
    ROOM ||--o{ WAITLIST_ENTRY : queued_for
    ROOM ||--o{ RESERVATION_CHANGE_REQUEST : targets
    ROOM ||--o{ FACILITY_ISSUE : has

    FACILITY ||--o{ ROOM_FACILITY : assigned_to
    RESERVATION ||--o{ RESERVATION_CHANGE_REQUEST : modifies
    RESERVATION ||--o| WAITLIST_ENTRY : claimed_from
    FACILITY_ISSUE ||--o{ FACILITY_ISSUE_UPDATE : tracks
```

### Key Schema Additions vs. Plan

- **Auth & Sessions:** `User` adds `role`, `passwordChangedAt`, `pushToken`, `pushTokenExpiresAt`; plus `RefreshToken` (`tokenHash`, `familyId`, `revokedAt`) and `WebSession` (`tokenHash`, `expiresAt`).
- **Rooms:** `Room` adds unique `code`, `status` (`ACTIVE`/`MAINTENANCE`/`DISABLED`), `statusNote`, and cover image fields; plus `RoomImage` for multi-photo galleries and `RoomBlock` for temporary closures.
- **Reservations:** Adds approval metadata (`decidedAt`, `decidedById`, `rejectionReason`), policy/expiry fields (`pendingExpiresAt`, `policyReviewRequired`), event metadata (`purpose`, `organization`, `expectedAttendees`), private document metadata (`documentKey`, `documentName`, `documentMime`, `documentSize`), and attendance timestamps (`checkedInAt`, `checkedOutAt`, `noShowAt`).
- **Workflows:** Adds `ReservationChangeRequest`, `FacilityIssue`, `FacilityIssueUpdate`, `WaitlistEntry`, and `InboxNotification` (idempotent via unique `eventKey`).
- **Indexing & Integrity:** Composite indexes cover overlap queries (`[roomId, startsAt, endsAt, status]`), maintenance sweeps (`[status, pendingExpiresAt]`, `[status, startsAt]`), and cursor/paged lists. `Reservation` and `FacilityIssue` use `onDelete: Restrict` for `User`/`Room`; child artifacts (`RoomFacility`, `ClassSchedule`, `RoomImage`, `RoomBlock`, `WebSession`, `RefreshToken`, `WaitlistEntry`, `InboxNotification`) cascade on delete.

---

## 8. Availability, Booking & Workflow Logic

### Availability Rules

A room is available for `[startsAt, endsAt)` only when:
1. `Room.status === ACTIVE`.
2. Capacity ≥ `minCapacity` and all requested `facilityIds` are present.
3. No overlapping `ClassSchedule`.
4. No overlapping active `RoomBlock` (`cancelledAt IS NULL`).
5. No overlapping active `Reservation` (`PENDING` with unexpired `pendingExpiresAt`, or `CONFIRMED` without `checkedOutAt`).
6. Overlap check remains strict half-open: `newStart < existingEnd AND newEnd > existingStart` (adjacent slots allowed).

### Booking Policy (`server/src/common/booking-policy.ts`)

- **Horizon:** Start time must be in the future and within **30 days** (`MAX_BOOKING_HORIZON_MS`).
- **Duration:** Minimum **15 minutes**, maximum **8 hours**.
- **Pending cap:** Maximum **3** active `PENDING` reservations per student (`MAX_PENDING_PER_STUDENT`).
- **Pending expiry:** `min(now + 24h, startsAt)`.
- **Check-in window:** Opens **15 minutes before** `startsAt` and closes **15 minutes after** `startsAt` (capped at `endsAt`).

### Approval, Check-In & Conflict-Safe Flow

```mermaid
sequenceDiagram
    actor Student
    actor Admin
    participant App as Mobile App
    participant API as NestJS API
    participant DB as PostgreSQL
    participant Files as Private Storage

    Student->>App: Select slot + attach permission PDF/JPG/PNG
    App->>API: POST /reservations (multipart)
    API->>Files: Stage & validate file (MIME, magic bytes, <=10MB)
    API->>DB: Begin tx + lock Room row
    API->>DB: Recheck schedules, blocks & active reservations
    alt Slot available
        API->>Files: Promote document to private storage
        API->>DB: Insert PENDING reservation + commit
        API-->>App: 201 Created (PENDING)
    else Conflict
        API->>DB: Roll back tx & clean staging file
        API-->>App: 409 RESERVATION_CONFLICT
    end

    Admin->>App: Review request & permission document
    App->>API: PATCH /reservations/admin/:id/approve
    API->>DB: Lock & transition PENDING → CONFIRMED
    API-->>Student: Inbox notification + optional Expo Push

    Student->>App: Scan room Check-In QR (within ±15m window)
    App->>API: POST /reservations/:id/check-in
    API->>DB: Record checkedInAt
```

### Automated Maintenance & Concurrency

- **Room Row Locking:** Reservation creation and approval serialize per room inside PostgreSQL transactions to prevent concurrent double bookings.
- **PostgreSQL Advisory Locks (`advisory-locks.ts`):** Coordinate single-runner background maintenance (`RESERVATION_MAINTENANCE_LOCK_KEY`), web session cleanup (`WEB_SESSION_CLEANUP_LOCK_KEY`), and admin user mutations (`ADMIN_USER_LOCK_KEY`).
- **Background Sweeps:** Automatically expire undecided `PENDING` reservations, mark un-checked-in `CONFIRMED` bookings as `NO_SHOW` (releasing the slot and triggering waitlist offers where enabled), and clean orphaned staging/document files.

---

## 9. Authentication and Security

| Control | Planned | Implemented |
| --- | --- | --- |
| **Password Hashing** | Argon2id | `@node-rs/argon2` (Argon2id) |
| **Mobile Tokens** | Single JWT in SecureStore; no refresh | Short-lived access JWT (`15m`) + rotating `RefreshToken` (`14d`) with family revocation & reuse detection; stored in `expo-secure-store` |
| **Token Revocation** | Not in MVP | Redis-backed `TokenRevocationService` + `User.passwordChangedAt` check on JWT strategy |
| **Web Auth** | Not specified | HttpOnly `WebSession` cookie + `X-CSRF-Token` validation |
| **Rate & Upload Limiting** | Not in MVP | `@nestjs/throttler` with `RedisThrottlerStorage` (fail-closed in prod) + `UploadLimiterService` (concurrency & hourly upload caps) |
| **HTTP Hardening** | HTTPS + DTO validation | `helmet()`, strict `CORS_ORIGIN` allowlist, JSON body limits (`32kb`/`256kb`), `TRUST_PROXY`, `ValidationPipe` (`whitelist`, `forbidNonWhitelisted`) |
| **File Security** | Not in MVP | Private `DOCUMENT_STORAGE_DIR` outside web root, MIME/size checks, `sharp` re-encoding for room images, `Content-Disposition: attachment` on downloads |
| **Mobile Hardening** | Tokens outside SQLite | AES-256-GCM encrypted SQLite personal cache on Android, `usesCleartextTraffic="false"` (`with-no-cleartext` plugin), `allowBackup: false`, cache + key wipe on logout |

---

## 10. Failure Handling & Observability

All planned failure modes in [architecture-plan.md](./architecture-plan.md) are implemented, plus:

| Failure / Signal | Implemented Behavior |
| --- | --- |
| **Access token expired (`401`)** | Mobile API client transparently calls `POST /auth/refresh` once and retries; if refresh fails, clears session & encrypted cache and redirects to Login |
| **Rate / upload limit hit (`429`)** | Returns structured `ApiError` and logs `rate_limit_rejected` / `upload_concurrency_rejected` / `upload_hourly_limit_exceeded` |
| **Redis limiter unavailable (`503`)** | Production fails closed for protected/write paths (`rate_limiter_unavailable` / `upload_limiter_unavailable`) |
| **Request tracing & health** | Every HTTP request carries `X-Request-Id` and emits structured JSON logs (`requestId`, `method`, `route`, `status`, `durationMs`); `/api/v1/health/ready` reports PostgreSQL + Redis health |
| **Unhandled React error** | Mobile wraps the root tree in an `ErrorBoundary` with safe recovery UI |

---

## 11. Testing, CI/CD & Deployment

### Testing Stack

- **Server (`server/`):**
  - **Vitest** (`npm test`, `npm run test:e2e`) covering auth/web-sessions, availability, reservations, conflict concurrency, approval workflow, QR check-in, maintenance/no-show, room management/gallery, class schedules, admin users/stats, Redis cache, and dedicated `security-hardening.spec.ts`.
  - **Smoke & Load Testing:** `npm run test:smoke` (`scripts/smoke-api.mjs`) and `npm run test:load` (`scripts/load-test.mjs` with p95 baseline comparison).
  - **Static Checks:** `tsc --noEmit` and `oxlint --type-aware`.
- **Mobile (`mobile/`):**
  - **Jest + React Native Testing Library** (`npm test`) covering auth/login/register forms, room search/schedule/gallery/QR scan, reservations, booking tools, notifications/reminders, saved rooms, admin flows, and storage security (`cache-crypto.test.ts`, `database.security.test.ts`, `database.web.security.test.ts`).
  - **Static Checks:** `tsc --noEmit`, `expo lint`, and `expo export` for both Android and Web.

### CI/CD & Environments

- **GitHub Actions (`.github/workflows/`):**
  - `ci.yml`: Secret scanning (`gitleaks`), `npm audit --omit=dev`, Prisma schema & migration validation, server/mobile typecheck, lint, test suites, and Expo exports.
  - `build-apk.yml`: Signed Android APK builds via EAS (`eas build --platform android --profile apk`).
  - `deploy-vps.yml`: Automated VPS deployment workflow.
- **Deployment Targets:**
  - **Local:** `docker-compose.yml` (PostgreSQL, Redis, NestJS API, Expo web preview).
  - **Railway (Primary Production API):** Backend-first deployment (`server/railway.json`) with automatic `prisma migrate deploy` (`preDeployCommand`), private PostgreSQL & Redis, and persistent volume mounted at `/app/private-documents` (`RAILWAY_RUN_UID=0`). See [railway-deployment.md](./railway-deployment.md).
  - **VPS (Alternative Self-Hosted):** `deploy/docker-compose.vps.yml` + `deploy/Caddyfile` + backup/restore scripts. See [vps-deployment.md](./vps-deployment.md).
