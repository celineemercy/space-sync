# space-sync

Campus room discovery, reservation, and facility management platform built with **Expo React Native** (Android & Web) and **NestJS + Prisma + PostgreSQL + Redis**.

## Features

### Students
- **Account & Security:** Campus email OTP registration, self-service 6-digit OTP password reset, profile metadata (full name & student ID), password change, and Play Store compliant in-app account deletion (`/delete-account`).
- **Room Discovery:** Schedule-aware availability search (date, time, capacity, facilities, *"Available next hour"* quick-chip), multi-photo room galleries, saved rooms with encrypted local notes, and same-day room/time alternatives.
- **Reservations & Waitlist:** Permit upload (PDF/JPG/PNG with client-side image compression and server-side EXIF stripping), per-room instant auto-approval, FIFO waitlist with 10-minute claim offers and push notifications, booking change requests, direct cancellation, and `.ics` calendar export.
- **Check-In & Offline Support:** QR room scanning (`space-sync:room:<code>`), timed check-in with automatic no-show release, early check-out, local reminders, encrypted SQLite offline cache, and 6-language localization (`en`, `id`, `ja`, `zh`, `ko`, `th`).

### Administrators
- **Approval Queue:** Search by email, name, NIM, or room; filter by status/date; review permit documents; approve or reject with one-tap reason presets; export formula-safe CSV reports.
- **Room & Schedule Management:** Manage rooms, photo galleries, renovation/disabled statuses with bulk cancellation of affected bookings, per-room auto-approval policies, temporary room blocks, CSV class schedule imports, and dynamic check-in QR codes.
- **Facility Reports & Operations:** Track private student facility issue reports, manage admin accounts, inspect persistent `AuditLog` history, and scrape token-protected Prometheus metrics (`/api/v1/metrics`).

## Tech Stack

- **Mobile & Web:** Expo SDK 58, React Native, Expo Router, TanStack Query, SQLite, SecureStore, TypeScript
- **Backend:** NestJS 12, Prisma 7, PostgreSQL 17 (with `btree_gist` non-overlap exclusion constraint), Redis 7, BullMQ, Sharp, Argon2id
- **Deployment & CI:** Docker Compose, Caddy HTTPS reverse proxy, EAS Build/Submit, GitHub Actions (unit, PostgreSQL E2E, live smoke test, Gitleaks secret scan)

## Project Structure

```text
space-sync/
├── mobile/    # Expo React Native app (Android + Web)
├── server/    # NestJS API, Prisma schema, migrations, E2E & smoke scripts
├── deploy/    # Production VPS Docker Compose, Caddyfile, backup/restore scripts
├── docs/      # Architecture, deployment, Play Store checklist, OpenAPI 3.1 spec
└── docker-compose.yml
```

## Quick Start

1. Copy the environment template and update placeholder secrets:

   ```bash
   cp .env.example .env
   ```

2. Start PostgreSQL, Redis, the API, and the web preview:

   ```bash
   docker compose --profile full up -d --build
   docker compose --profile full exec server npm run db:seed
   ```

3. Open the web preview at `http://localhost:8081` (API at `http://localhost:3000/api/v1`).

4. For Android development:

   ```bash
   cd mobile
   npm ci
   npm start
   ```

To provision an administrator account on the server:

```bash
cd server
npm run build
ADMIN_EMAIL=admin@campus.edu ADMIN_PASSWORD="your-strong-password" npm run admin:provision
```

## Verification

Run in both `server/` and `mobile/`:

```bash
npm ci
npm run typecheck
npm run lint
npm test
```

Additional server checks: `npm run build`, `npm run test:e2e`, `npm run test:smoke`, and `npm run openapi:generate`.

## Documentation

- [API OpenAPI 3.1 Spec](docs/openapi.json)
- [Play Store Launch Checklist](docs/play-store-checklist.md)
- [VPS Production Deployment](docs/vps-deployment.md)
- [Architecture Overview](docs/architecture-implemented.md)
- [Booking Workflows & Facility Reports](docs/booking-tools.md)
- [Testing & Build Guide](docs/testing-guide.md)
- [CI/CD Pipeline](docs/ci-cd.md)
- [Security Review](docs/security-review.md)
