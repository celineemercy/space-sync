# Architecture: space-sync

## Overview & Purpose

**space-sync** is a campus room discovery and reservation application built for Android (with an Expo web preview for development). It enables students to search available campus rooms based on schedule, capacity, and facilities, submit reservation requests with a permission document, receive decision notifications, and manage bookings. Campus admins review pending requests and approve or reject them directly within the same application.

## Tech Stack

- **Mobile (Client):** React Native, Expo (Expo Router), TypeScript, SQLite (`expo-sqlite`), `expo-secure-store`, `expo-camera`, `expo-notifications`
- **Backend (API):** NestJS (modular monolith), TypeScript, REST API (`/api/v1`)
- **Database & ORM:** PostgreSQL + Prisma
- **Infrastructure & Tooling:** Docker Compose (PostgreSQL, API, web preview, VPS deployment), Jest, Vitest, ESLint

## System Architecture

```mermaid
flowchart LR
    Student[Student / Admin]
    App[Expo Mobile App]
    API[NestJS REST API /api/v1]
    DB[(PostgreSQL)]
    Files[(Private Document Storage)]
    ExpoPush[Expo Push Service]

    Student -->|Uses Android App| App
    App -->|HTTPS + JWT Bearer| API
    API -->|Prisma ORM| DB
    API -->|Stores PDF/JPG/PNG| Files
    API -.->|Optional Decision Alerts| ExpoPush
```

- **Client-Server Separation:** The NestJS backend and PostgreSQL are the authoritative source of truth for authentication, availability, reservation conflict checks, and approval decisions.
- **Local Cache & Secure Storage:** The mobile app uses `expo-secure-store` for JWT session storage and SQLite for offline read caching of rooms, saved-room notes, and reservations. All state-changing operations (login, create reservation, upload document, approve/reject, cancel) require an active API connection.
- **Timezone:** Timestamps are stored in UTC in PostgreSQL and formatted for campus time (`Asia/Jakarta`) in the client.

## Project Structure

```text
space-sync/
├── mobile/                  # Expo / React Native app and web preview
│   ├── src/
│   │   ├── app/             # Expo Router screens ((auth), (app)/(tabs), modals/details)
│   │   ├── components/      # Shared UI components
│   │   ├── features/        # Auth, rooms, availability, reservations, reminders, notifications
│   │   ├── lib/             # API client, date utilities, config
│   │   ├── providers/       # Auth and app providers
│   │   └── storage/         # SQLite cache and SecureStore session adapters
│   └── package.json
├── server/                  # NestJS API, Prisma schema, migrations, seed, admin CLI
│   ├── prisma/
│   │   ├── schema.prisma
│   │   ├── migrations/
│   │   └── seed.ts
│   ├── src/
│   │   ├── auth/            # JWT login and push-token endpoints
│   │   ├── rooms/           # Room listing, detail, and class schedule endpoints
│   │   ├── availability/    # Schedule-aware room availability search
│   │   ├── reservations/    # Student & admin reservation workflows + document handling
│   │   ├── health/          # Health check endpoint
│   │   ├── prisma/          # Prisma service/module
│   │   └── common/          # Shared guards, decorators, and utilities
│   └── package.json
├── deploy/                  # VPS Docker Compose and deployment config
├── docs/                    # Architecture plan, testing guide, CI/CD, and release records
├── docker-compose.yml       # Local PostgreSQL, API, and web preview services
├── .env.example             # Environment variable template
├── README.md                # Project overview, 12-meeting scope, and quick start
└── Architecture.md          # System architecture specification
```

## Main Entities & Enums

Defined in `server/prisma/schema.prisma`:

1. **UserRole** (Enum): `STUDENT`, `ADMIN`
2. **ReservationStatus** (Enum): `PENDING`, `CONFIRMED`, `REJECTED`, `EXPIRED`, `CANCELLED`
3. **User**
   - `id`, `email` (unique), `passwordHash`, `role`, `pushToken` (unique, nullable), `pushTokenExpiresAt`, `createdAt`, `updatedAt`
4. **Room**
   - `id`, `code` (unique), `name`, `location`, `capacity`, `description`, `createdAt`, `updatedAt`
5. **Facility**
   - `id`, `name` (unique)
6. **RoomFacility**
   - `roomId`, `facilityId` (composite primary key `[roomId, facilityId]`)
7. **ClassSchedule**
   - `id`, `roomId`, `title`, `startsAt`, `endsAt`, `createdAt`, `updatedAt`
8. **Reservation**
   - `id`, `userId`, `roomId`, `startsAt`, `endsAt`, `status` (default `PENDING`), `cancelledAt`, `decidedAt`, `decidedById`, `rejectionReason`, `documentKey`, `documentName`, `documentMime`, `documentSize`, `createdAt`, `updatedAt`

## Database & Business Rules

- **Conflict Prevention:** Reservation creation checks overlapping `ClassSchedule` entries and active reservations (`PENDING` / `CONFIRMED`) inside a database transaction before persisting.
- **Permission Document:** Student reservation requests require one uploaded permission file (PDF, JPG, or PNG, up to 10 MB) stored in the private `DOCUMENT_STORAGE_DIR` volume.
- **Approval Workflow:** New reservations start as `PENDING` and hold the requested time slot until an `ADMIN` approves (`CONFIRMED`), rejects (`REJECTED` with optional reason), or the requester cancels (`CANCELLED`).
- **Cascades & Referential Integrity:** `RoomFacility` and `ClassSchedule` cascade on `Room` deletion; `Reservation` restricts deletion of referenced `User` and `Room` records.

## Backend API Routes (`/api/v1`)

- **Health**
  - `GET /api/v1/health`
- **Auth**
  - `POST /api/v1/auth/login`
  - `POST /api/v1/auth/push-token`
  - `DELETE /api/v1/auth/push-token`
- **Rooms & Availability**
  - `GET /api/v1/rooms`
  - `GET /api/v1/rooms/availability`
  - `GET /api/v1/rooms/:roomId`
  - `GET /api/v1/rooms/:roomId/schedule`
- **Reservations (Student)**
  - `POST /api/v1/reservations`
  - `GET /api/v1/reservations/mine`
  - `GET /api/v1/reservations/:reservationId/document`
  - `PATCH /api/v1/reservations/:reservationId/cancel`
- **Reservations & Stats (Admin)**
  - `GET /api/v1/admin/stats`
  - `GET /api/v1/reservations/admin`
  - `GET /api/v1/reservations/admin/:reservationId`
  - `PATCH /api/v1/reservations/admin/:reservationId/approve`
  - `PATCH /api/v1/reservations/admin/:reservationId/reject`

## Mobile Screens (Expo Router)

1. **Auth (`(auth)/login.tsx`):** Account sign-in with form validation, JWT persistence in `SecureStore`, and automatic logout on `401`.
2. **Search (`(app)/(tabs)/search.tsx`):** Room discovery with date, time range, capacity, and facility filters, plus quick entry to QR scanning.
3. **Room Detail (`(app)/room/[id].tsx`):** Room information, facilities, schedule view, save-to-favorites toggle, permission document picker, and reservation submission.
4. **QR Scanner (`(app)/scan.tsx`):** Camera-based QR scanner supporting `space-sync:room:<CODE>` (or `<CODE>`) payloads to open room details directly, with permission-denied and invalid-code handling.
5. **Saved (`(app)/(tabs)/saved.tsx`):** Locally persisted saved rooms and personal notes stored in SQLite.
6. **Reservations (`(app)/(tabs)/reservations.tsx`) & Detail (`(app)/reservation/[id].tsx`):** User booking list, status badges, local 30-minute reminder toggle, optional decision alert opt-in, and reservation cancellation.
7. **Admin Queue (`(app)/admin.tsx`) & Request Detail (`(app)/admin-request/[id].tsx`):** Admin view to inspect pending requests, view/download permission documents, and approve or reject reservations.

## Environment & Deployment

- **Local Development:** `docker-compose.yml` runs PostgreSQL, the NestJS API, and the Expo web preview using `.env` (templated from `.env.example`).
- **Admin Provisioning:** Server supports `npm run admin:provision` with `ADMIN_EMAIL` and `ADMIN_PASSWORD`.
- **Production / Course Release:** Configured via `deploy/docker-compose.vps.yml`, GitHub Actions CI/CD (`.github/`), and EAS Android APK builds.
