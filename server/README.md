# space-sync API

NestJS 12 + Prisma 7 + PostgreSQL 17 + Redis 7 API powering **space-sync**.

## Local Setup (Docker)

From the repository root:

```bash
cp .env.example .env
docker compose --profile full up -d --build
docker compose --profile full exec server npm run db:seed
```

The API runs at `http://localhost:3000/api/v1` (PostgreSQL on host port `5433`).

## Native Development

Copy `.env.example` to `.env`, set `DATABASE_URL` and `JWT_SECRET`, then run:

```bash
npm ci
npm run db:generate
npm run db:migrate
npm run db:seed
npm run start:dev
```

### Key Operational Notes
- **Admin Provisioning:** Build first, then run `ADMIN_EMAIL=... ADMIN_PASSWORD=... npm run admin:provision`.
- **Storage:** Defaults to local private disk (`DOCUMENT_STORAGE_DIR`). Set `S3_BUCKET` (plus credentials/endpoint) to enable S3/R2 object storage and optional `PUBLIC_CDN_URL`.
- **Redis & Queues:** Required in production (`REDIS_URL` or `REDIS_HOST`) for shared rate limiting, JWT user caching, inbox unread counts, and BullMQ push/receipt jobs.
- **Observability:** Set `METRICS_TOKEN` to expose Prometheus metrics at `GET /api/v1/metrics` and `SENTRY_DSN` for opt-in PII-scrubbed error reporting.

## Quality Checks

```bash
npm run typecheck
npm run lint
npm test
npm run build
npm run test:e2e
npm run test:smoke
npm run openapi:generate
```

Production VPS deployment uses [`../deploy/docker-compose.vps.yml`](../deploy/docker-compose.vps.yml) with Caddy HTTPS (see [`../docs/vps-deployment.md`](../docs/vps-deployment.md)).
